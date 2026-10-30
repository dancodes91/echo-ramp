/**
 * Business payments on top of the provider contract.
 *
 * A create is claimed in the database before the HTTP call. The claim is a
 * compare-and-set, so a repeated Idempotency-Key cannot send a second
 * payment. N3XT has no idempotency key. The row id is embedded in the
 * description and the sweep finds it with GET only.
 */
import { randomUUID } from 'node:crypto';

import type {
  BusinessPayment,
  BusinessPaymentsProvider,
  BusinessWallet,
  ProviderEscrow,
} from '../adapters/contracts/business-payments.provider.js';
import { businessPaymentsProviderFor } from '../adapters/n3xt/n3xt.adapter.js';
import { N3xtApiError } from '../adapters/n3xt/n3xt.client.js';
import { descriptionHasRhezaRef, rhezaRef, usdToCents } from '../adapters/n3xt/n3xt-map.js';
import { config } from '../config/index.js';
import { accountsRepo, type AccountsRepository } from '../db/repositories/accounts.repo.js';
import {
  businessPaymentsRepo,
  escrowAgreementsRepo,
  type BusinessPaymentRow,
  type BusinessPaymentsRepository,
  type EscrowAgreementRow,
  type EscrowAgreementsRepository,
} from '../db/repositories/business-payments.repo.js';
import {
  providerConnectionsRepo,
  type ProviderConnectionsRepository,
} from '../db/repositories/provider-connections.repo.js';
import { AppError, ConflictError, NotFoundError } from '../errors/app.error.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import { MoneyError } from '../errors/money.error.js';
import { isCircuitOpen } from '../lib/circuit-breaker.js';
import { logger } from '../lib/logger.js';
import { accountService } from './account.service.js';
import { auditService, type RecordAuditInput } from './audit.service.js';
import {
  AccountAccessRole,
  ProviderCapability,
  ProviderConnectionStatus,
  VerificationStatus,
  type ProviderConnection,
} from '../types/index.js';

const log = logger.child({ name: 'business-payments' });

const PROVIDER = 'n3xt';
const CAPABILITY = ProviderCapability.BusinessPayments;
const CACHE_MS = 15_000;
const ALIAS = /^[a-z][a-z0-9_]{0,31}$/;

export class BusinessPaymentsError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'BusinessPaymentsError';
  }
}

export interface BusinessWalletsView {
  linked: boolean;
  environment: 'beta' | 'omega' | 'production' | null;
  moneyMovementEnabled: boolean;
  businessName: string | null;
  wallets: readonly BusinessWallet[];
}

export interface BusinessCounterparty {
  accountId: string;
  displayName: string;
  businessName: string | null;
}

export interface SendResult<T> {
  record: T;
  replay: boolean;
  uncertain: boolean;
}

export interface SweepCounts {
  scanned: number;
  refreshed: number;
  drifted: number;
  skipped: number;
  errors: number;
}

export interface BusinessPaymentsDeps {
  connections: Pick<
    ProviderConnectionsRepository,
    'find' | 'findActiveByExternalRef' | 'listActive' | 'upsert'
  >;
  payments: Pick<
    BusinessPaymentsRepository,
    | 'insert'
    | 'findById'
    | 'findByIdempotency'
    | 'findByProviderPaymentId'
    | 'compareAndSetStatus'
    | 'saveOutcome'
    | 'listByAccount'
    | 'listResolvable'
    | 'upsertObserved'
  >;
  escrows: Pick<
    EscrowAgreementsRepository,
    | 'insert'
    | 'findById'
    | 'findByIdempotency'
    | 'findByProviderId'
    | 'compareAndSetStatus'
    | 'listByAccount'
    | 'listOpen'
    | 'save'
    | 'upsertObserved'
  >;
  accounts: Pick<AccountsRepository, 'findById'>;
  providerFor(alias: string): BusinessPaymentsProvider;
  audit: { record(input: RecordAuditInput): Promise<unknown> };
  requireAccess(userId: string, accountId: string, role: AccountAccessRole): Promise<unknown>;
  moneyMovementEnabled(): boolean;
  environment(): 'beta' | 'omega' | 'production' | undefined;
  now(): number;
}

interface LiveLink {
  accountId: string;
  businessRef: string;
  alias: string;
  businessName: string | null;
  defaultWalletRef: string | null;
  connection: ProviderConnection;
}

interface Actor {
  actorType: 'user' | 'admin' | 'system';
  actorId: string;
  ipAddress?: string | null;
}

interface SyncResult {
  changed: number;
  errors: number;
}

function defaultDeps(): BusinessPaymentsDeps {
  return {
    connections: providerConnectionsRepo,
    payments: businessPaymentsRepo,
    escrows: escrowAgreementsRepo,
    accounts: accountsRepo,
    providerFor: businessPaymentsProviderFor,
    audit: auditService,
    requireAccess: (userId, accountId, role) => accountService.requireAccess(userId, accountId, role),
    moneyMovementEnabled: () => config.N3XT_MONEY_MOVEMENT_ENABLED,
    environment: () => config.N3XT_ENVIRONMENT,
    now: () => Date.now(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505';
}

function cleanUserText(text: string): string {
  return text
    .replace(/Rheza ref [0-9a-f-]{36}/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function withRef(id: string, text: string): string {
  const user = cleanUserText(text);
  const prefix = rhezaRef(id);
  return user.length === 0 ? prefix : `${prefix} — ${user}`;
}

function parseAmount(value: string): string {
  try {
    const cents = usdToCents(value);
    if (BigInt(cents) <= 0n) {
      throw new BusinessPaymentsError('invalid_amount', 'Amount must be greater than zero', 422);
    }
    return cents;
  } catch (error) {
    if (error instanceof BusinessPaymentsError) {
      throw error;
    }
    if (error instanceof MoneyError) {
      throw new BusinessPaymentsError(
        'invalid_amount',
        'Amount must be a positive USD amount with at most two decimal places',
        422,
      );
    }
    throw error;
  }
}

function aliasOf(connection: ProviderConnection): string {
  const alias = connection.metadata.credentialAlias;
  if (typeof alias !== 'string' || !ALIAS.test(alias)) {
    throw new ConfigurationError('N3XT connection is missing its credential alias');
  }
  return alias;
}

function textMeta(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function emptySweep(): SweepCounts {
  return { scanned: 0, refreshed: 0, drifted: 0, skipped: 0, errors: 0 };
}

export class BusinessPaymentsService {
  private readonly syncedAt = new Map<string, number>();
  private readonly walletCache = new Map<string, { at: number; wallets: readonly BusinessWallet[] }>();

  constructor(private readonly deps: BusinessPaymentsDeps = defaultDeps()) {}

  async linkAccount(input: {
    accountId: string;
    credentialAlias: string;
    actorId: string;
    ipAddress?: string | null;
  }): Promise<ProviderConnection> {
    if (!ALIAS.test(input.credentialAlias)) {
      throw new BusinessPaymentsError('invalid_alias', 'Credential alias is not valid', 422);
    }
    const account = await this.deps.accounts.findById(input.accountId);
    if (!account) {
      throw new NotFoundError('Account not found');
    }
    const provider = this.deps.providerFor(input.credentialAlias);
    const profile = await provider.whoami();
    const wallets = await provider.listWallets();
    const defaultWallet = wallets.find((wallet) => wallet.nickname === 'Default Wallet') ?? wallets[0] ?? null;
    const taken = await this.deps.connections.findActiveByExternalRef(
      PROVIDER,
      CAPABILITY,
      profile.businessRef,
    );
    if (taken && taken.accountId !== input.accountId) {
      throw new ConflictError('This N3XT business is already linked to another Rheza account');
    }
    let connection: ProviderConnection;
    try {
      connection = await this.deps.connections.upsert({
        accountId: input.accountId,
        provider: PROVIDER,
        capability: CAPABILITY,
        externalRef: profile.businessRef,
        status: ProviderConnectionStatus.Active,
        verificationStatus: VerificationStatus.Approved,
        providerStatus: 'linked',
        metadata: {
          credentialAlias: input.credentialAlias,
          businessName: profile.businessName,
          defaultWalletRef: defaultWallet?.ref ?? null,
        },
        connectedAt: new Date(this.deps.now()),
        failureReason: null,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('This N3XT business is already linked to another Rheza account');
      }
      throw error;
    }
    await this.audit({
      actorType: 'admin',
      actorId: input.actorId,
      ipAddress: input.ipAddress,
      action: 'n3xt.linked',
      resourceType: 'provider_connection',
      resourceId: connection.id,
      changes: {
        accountId: input.accountId,
        businessRef: profile.businessRef,
        credentialAlias: input.credentialAlias,
        defaultWalletRef: defaultWallet?.ref ?? null,
      },
    });
    this.invalidate(input.accountId);
    return connection;
  }

  async unlinkAccount(input: {
    accountId: string;
    actorId: string;
    ipAddress?: string | null;
  }): Promise<ProviderConnection> {
    const existing = await this.deps.connections.find(input.accountId, PROVIDER, CAPABILITY);
    if (!existing || existing.status !== ProviderConnectionStatus.Active) {
      throw new NotFoundError('N3XT is not linked to this account');
    }
    const connection = await this.deps.connections.upsert({
      accountId: input.accountId,
      provider: PROVIDER,
      capability: CAPABILITY,
      externalRef: existing.externalRef,
      status: ProviderConnectionStatus.Disconnected,
      verificationStatus: existing.verificationStatus,
      providerStatus: 'unlinked',
      metadata: { ...existing.metadata, unlinkedAt: new Date(this.deps.now()).toISOString() },
      connectedAt: existing.connectedAt,
      failureReason: null,
    });
    await this.audit({
      actorType: 'admin',
      actorId: input.actorId,
      ipAddress: input.ipAddress,
      action: 'n3xt.unlinked',
      resourceType: 'provider_connection',
      resourceId: connection.id,
      changes: { accountId: input.accountId, businessRef: existing.externalRef },
    });
    this.invalidate(input.accountId);
    return connection;
  }

  async listWallets(userId: string, accountId: string): Promise<BusinessWalletsView> {
    await this.deps.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    const link = await this.linkFor(accountId);
    const base = {
      environment: this.deps.environment() ?? null,
      moneyMovementEnabled: this.deps.moneyMovementEnabled(),
    };
    if (!link) {
      return { linked: false, businessName: null, wallets: [], ...base };
    }
    return {
      linked: true,
      businessName: link.businessName,
      wallets: await this.wallets(link, false),
      ...base,
    };
  }

  async listPayments(userId: string, accountId: string, limit = 50): Promise<BusinessPaymentRow[]> {
    await this.deps.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    await this.syncAccount(accountId).catch((error: unknown) => {
      log.warn({ err: error, accountId }, 'business_payment_sync_failed');
    });
    return this.deps.payments.listByAccount(accountId, limit);
  }

  async listCounterparties(userId: string, accountId: string): Promise<BusinessCounterparty[]> {
    await this.deps.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    const links = await this.deps.connections.listActive(PROVIDER, CAPABILITY);
    const rows: BusinessCounterparty[] = [];
    for (const link of links) {
      if (link.accountId === accountId) {
        continue;
      }
      const account = await this.deps.accounts.findById(link.accountId);
      rows.push({
        accountId: link.accountId,
        displayName: account?.displayName ?? 'Business',
        businessName: textMeta(link.metadata, 'businessName'),
      });
    }
    return rows;
  }

  async sendInstantPayment(input: {
    userId: string;
    accountId: string;
    idempotencyKey: string;
    recipientAccountId: string;
    senderWalletRef?: string;
    amount: string;
    description: string;
    ipAddress?: string | null;
  }): Promise<SendResult<BusinessPaymentRow>> {
    await this.deps.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    this.assertMoneyMovement();
    const cents = parseAmount(input.amount);
    const link = await this.requireLink(input.accountId);
    const counterparty = await this.requireCounterparty(input.accountId, input.recipientAccountId);
    const wallet = await this.requireWallet(link, input.senderWalletRef, cents);
    const actor: Actor = { actorType: 'user', actorId: input.userId, ipAddress: input.ipAddress };
    const row = await this.claimPayment({
      accountId: input.accountId,
      idempotencyKey: input.idempotencyKey,
      cents,
      counterparty,
      walletRef: wallet.ref,
      description: input.description,
    });
    if (row.status !== 'submitted') {
      return { record: row, replay: true, uncertain: row.status === 'unknown' };
    }
    const provider = this.deps.providerFor(link.alias);
    try {
      const created = await provider.sendInstantPayment({
        senderWalletRef: wallet.ref,
        recipientBusinessRef: counterparty.businessRef,
        amountCents: cents,
        description: row.description ?? withRef(row.id, input.description),
      });
      let remote: BusinessPayment | null = null;
      try {
        remote = await provider.getPayment(created.providerPaymentId);
      } catch (error) {
        log.warn({ err: error, paymentId: row.id }, 'business_payment_read_after_send_failed');
      }
      const saved = await this.deps.payments.saveOutcome(row.id, {
        status: remote?.status ?? 'submitted',
        providerStatus: remote?.providerStatus ?? null,
        providerPaymentId: created.providerPaymentId,
        kind: remote?.kind ?? 'instant',
        direction: remote?.direction ?? 'out',
        counterpartyBusinessRef: remote?.counterpartyBusinessRef ?? counterparty.businessRef,
        counterpartyName: remote?.counterpartyName ?? counterparty.name,
        senderWalletRef: remote?.senderWalletRef ?? wallet.ref,
      });
      await this.auditStatus(actor, 'business_payment', saved.id, 'submitted', saved.status);
      this.invalidate(input.accountId);
      return { record: saved, replay: false, uncertain: false };
    } catch (error) {
      return this.settlePaymentFailure(row, error, actor);
    }
  }

  async listEscrows(userId: string, accountId: string): Promise<EscrowAgreementRow[]> {
    await this.deps.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    await this.syncAccount(accountId).catch((error: unknown) => {
      log.warn({ err: error, accountId }, 'escrow_sync_failed');
    });
    return this.deps.escrows.listByAccount(accountId);
  }

  async createEscrow(input: {
    userId: string;
    accountId: string;
    idempotencyKey: string;
    recipientAccountId: string;
    initiator: 'payer' | 'recipient';
    walletRef?: string;
    amount: string;
    description: string;
    tradeRef?: string | null;
    milestoneRef?: string | null;
    ipAddress?: string | null;
  }): Promise<SendResult<EscrowAgreementRow>> {
    await this.deps.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    this.assertMoneyMovement();
    const cents = parseAmount(input.amount);
    const link = await this.requireLink(input.accountId);
    const counterparty = await this.requireCounterparty(input.accountId, input.recipientAccountId);
    const wallet = await this.requireWallet(link, input.walletRef, input.initiator === 'payer' ? cents : null);
    const actor: Actor = { actorType: 'user', actorId: input.userId, ipAddress: input.ipAddress };
    const row = await this.claimEscrow({
      accountId: input.accountId,
      idempotencyKey: input.idempotencyKey,
      cents,
      counterparty,
      role: input.initiator,
      description: input.description,
      tradeRef: input.tradeRef ?? null,
      milestoneRef: input.milestoneRef ?? null,
    });
    if (row.status !== 'submitted') {
      return { record: row, replay: true, uncertain: row.status === 'unknown' };
    }
    const provider = this.deps.providerFor(link.alias);
    try {
      const created = await provider.createEscrow({
        initiator: input.initiator,
        counterpartyBusinessRef: counterparty.businessRef,
        walletRef: wallet.ref,
        amountCents: cents,
        description: row.description ?? withRef(row.id, input.description),
      });
      await this.deps.escrows.save(row.id, {
        providerProgrammableId: created.providerProgrammableId,
        status: 'submitted',
      });
      const saved = await this.readEscrowBack(provider, row.id, created.providerProgrammableId);
      await this.auditStatus(actor, 'escrow_agreement', saved.id, 'submitted', saved.status);
      this.invalidate(input.accountId);
      return { record: saved, replay: false, uncertain: saved.status === 'unknown' };
    } catch (error) {
      return this.settleEscrowFailure(row, error, actor);
    }
  }

  async escrowAction(input: {
    userId: string;
    accountId: string;
    escrowId: string;
    action: 'accept' | 'decline' | 'fulfil' | 'cancel';
    walletRef?: string;
    ipAddress?: string | null;
  }): Promise<EscrowAgreementRow> {
    await this.deps.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    this.assertMoneyMovement();
    const link = await this.requireLink(input.accountId);
    const found = await this.deps.escrows.findById(input.escrowId);
    if (!found || found.accountId !== input.accountId) {
      throw new NotFoundError('Escrow not found');
    }
    const row = await this.refreshEscrow(link, found);
    const actor: Actor = { actorType: 'user', actorId: input.userId, ipAddress: input.ipAddress };
    const before = row.status;
    if (this.escrowActionAlreadyDone(row, input.action)) {
      return row;
    }
    const provider = this.deps.providerFor(link.alias);
    try {
      await this.dispatchEscrowAction(provider, link, row, input.action, input.walletRef);
    } catch (error) {
      if (error instanceof BusinessPaymentsError) {
        throw error;
      }
      if (error instanceof N3xtApiError && !error.sent) {
        throw new BusinessPaymentsError('n3xt_unavailable', 'N3XT could not be reached. Nothing was changed.', 503);
      }
      const refreshed = await this.refreshEscrow(link, row).catch(() => row);
      if (refreshed.status === before) {
        const message = error instanceof N3xtApiError ? error.message : 'N3XT did not accept that escrow step';
        throw new BusinessPaymentsError('n3xt_rejected', message, 422);
      }
      await this.auditStatus(actor, 'escrow_agreement', refreshed.id, before, refreshed.status);
      return refreshed;
    }
    if (input.action === 'cancel' && (row.status === 'locked' || row.status === 'fulfillment_pending')) {
      await this.deps.escrows.save(row.id, { metadata: { cancellationRequestedBy: 'us' } });
    }
    const saved = await this.refreshEscrow(link, await this.mustEscrow(row.id));
    if (saved.status !== before) {
      await this.auditStatus(actor, 'escrow_agreement', saved.id, before, saved.status);
    }
    this.invalidate(input.accountId);
    return saved;
  }

  async syncAccount(accountId: string, options: { force?: boolean } = {}): Promise<SyncResult> {
    if (!options.force && this.fresh(accountId)) {
      return { changed: 0, errors: 0 };
    }
    const link = await this.linkFor(accountId);
    if (!link) {
      return { changed: 0, errors: 0 };
    }
    const provider = this.deps.providerFor(link.alias);
    const result: SyncResult = { changed: 0, errors: 0 };
    await this.syncPayments(provider, link, result);
    await this.syncEscrows(provider, link, result);
    if (result.errors === 0) {
      this.syncedAt.set(accountId, this.deps.now());
    }
    return result;
  }

  async reconcileSweep(): Promise<SweepCounts> {
    const links = await this.deps.connections.listActive(PROVIDER, CAPABILITY);
    if (isCircuitOpen(PROVIDER)) {
      return { ...emptySweep(), scanned: links.length, skipped: links.length };
    }
    const counts = emptySweep();
    for (const link of links) {
      counts.scanned += 1;
      try {
        const result = await this.syncAccount(link.accountId, { force: true });
        counts.refreshed += 1;
        if (result.changed > 0) {
          counts.drifted += 1;
        }
        if (result.errors > 0) {
          counts.errors += 1;
        }
      } catch (error) {
        counts.errors += 1;
        log.warn({ err: error, accountId: link.accountId }, 'n3xt_reconcile_account_failed');
      }
    }
    return counts;
  }

  private async syncPayments(
    provider: BusinessPaymentsProvider,
    link: LiveLink,
    result: SyncResult,
  ): Promise<void> {
    const resolvable = await this.deps.payments.listResolvable(link.accountId);
    const attached = new Set<string>();
    let remotePayments: readonly BusinessPayment[] = [];
    try {
      remotePayments = await provider.listPayments(100);
    } catch (error) {
      result.errors += 1;
      log.warn({ err: error, accountId: link.accountId }, 'n3xt_payment_list_failed');
      return;
    }
    for (const remote of remotePayments) {
      try {
        const changed = await this.storeRemotePayment(link.accountId, remote, resolvable, attached);
        if (changed) {
          result.changed += 1;
        }
      } catch (error) {
        result.errors += 1;
        log.warn({ err: error, accountId: link.accountId }, 'n3xt_payment_store_failed');
      }
    }
    for (const row of resolvable) {
      if (attached.has(row.id) || row.providerPaymentId) {
        if (row.providerPaymentId && !remotePayments.some((item) => item.providerPaymentId === row.providerPaymentId)) {
          try {
            const remote = await provider.getPayment(row.providerPaymentId);
            if (remote && (await this.storeRemotePayment(link.accountId, remote, resolvable, attached))) {
              result.changed += 1;
            }
          } catch (error) {
            result.errors += 1;
            log.warn({ err: error, paymentId: row.id }, 'n3xt_payment_poll_failed');
          }
        }
        continue;
      }
      try {
        const found = await provider.findPaymentByRef(row.id, row.amountBase);
        if (found) {
          await this.attachPayment(row, found);
          attached.add(row.id);
          result.changed += 1;
        } else if (row.status === 'submitted') {
          await this.deps.payments.saveOutcome(row.id, {
            status: 'unknown',
            failureReason: 'N3XT did not confirm the payment',
          });
          await this.auditStatus(
            { actorType: 'system', actorId: 'business-payments-sync' },
            'business_payment',
            row.id,
            row.status,
            'unknown',
          );
          result.changed += 1;
        }
      } catch (error) {
        result.errors += 1;
        log.warn({ err: error, paymentId: row.id }, 'n3xt_payment_ref_lookup_failed');
      }
    }
  }

  private async storeRemotePayment(
    accountId: string,
    remote: BusinessPayment,
    resolvable: BusinessPaymentRow[],
    attached: Set<string>,
  ): Promise<boolean> {
    const existing = await this.deps.payments.findByProviderPaymentId(accountId, remote.providerPaymentId);
    if (existing) {
      const saved = await this.deps.payments.upsertObserved(this.observedPayment(accountId, remote));
      if (saved.status !== existing.status) {
        await this.auditStatus(
          { actorType: 'system', actorId: 'business-payments-sync' },
          'business_payment',
          saved.id,
          existing.status,
          saved.status,
        );
        return true;
      }
      return false;
    }
    const local = resolvable.find(
      (row) =>
        !attached.has(row.id) &&
        !row.providerPaymentId &&
        remote.kind !== 'fee' &&
        remote.amountCents === row.amountBase &&
        descriptionHasRhezaRef(remote.description, row.id),
    );
    if (local) {
      await this.attachPayment(local, remote);
      attached.add(local.id);
      return true;
    }
    await this.deps.payments.upsertObserved(this.observedPayment(accountId, remote));
    return true;
  }

  private observedPayment(accountId: string, remote: BusinessPayment) {
    return {
      accountId,
      providerPaymentId: remote.providerPaymentId,
      kind: remote.kind,
      direction: remote.direction,
      counterpartyBusinessRef: remote.counterpartyBusinessRef,
      counterpartyName: remote.counterpartyName,
      senderWalletRef: remote.senderWalletRef,
      amountBase: remote.amountCents,
      status: remote.status,
      providerStatus: remote.providerStatus,
      description: remote.description,
    };
  }

  private async attachPayment(row: BusinessPaymentRow, remote: BusinessPayment): Promise<void> {
    const saved = await this.deps.payments.saveOutcome(row.id, {
      status: remote.status,
      providerStatus: remote.providerStatus,
      providerPaymentId: remote.providerPaymentId,
      kind: remote.kind,
      direction: remote.direction,
      counterpartyBusinessRef: remote.counterpartyBusinessRef,
      counterpartyName: remote.counterpartyName,
      senderWalletRef: remote.senderWalletRef,
      failureReason: null,
    });
    await this.auditStatus(
      { actorType: 'system', actorId: 'business-payments-sync' },
      'business_payment',
      saved.id,
      row.status,
      saved.status,
    );
  }

  private async syncEscrows(
    provider: BusinessPaymentsProvider,
    link: LiveLink,
    result: SyncResult,
  ): Promise<void> {
    const open = await this.deps.escrows.listOpen(link.accountId);
    let remoteEscrows: readonly ProviderEscrow[] = [];
    try {
      remoteEscrows = await provider.listEscrows(100);
    } catch (error) {
      result.errors += 1;
      log.warn({ err: error, accountId: link.accountId }, 'n3xt_escrow_list_failed');
      return;
    }
    const seen = new Set<string>();
    for (const remote of remoteEscrows) {
      seen.add(remote.providerProgrammableId);
      try {
        if (await this.storeRemoteEscrow(link.accountId, remote, open)) {
          result.changed += 1;
        }
      } catch (error) {
        result.errors += 1;
        log.warn({ err: error, accountId: link.accountId }, 'n3xt_escrow_store_failed');
      }
    }
    for (const row of open) {
      if (row.status === 'created') {
        continue;
      }
      if (row.providerProgrammableId && seen.has(row.providerProgrammableId)) {
        continue;
      }
      try {
        if (!row.providerProgrammableId) {
          if (row.status === 'submitted') {
            await this.deps.escrows.save(row.id, {
              status: 'unknown',
              failureReason: 'N3XT did not confirm the escrow',
            });
            result.changed += 1;
          }
          continue;
        }
        const remote = await provider.getEscrow(row.providerProgrammableId);
        if (remote) {
          const saved = await this.applyRemoteEscrow(row, remote);
          if (saved.status !== row.status) {
            await this.auditStatus(
              { actorType: 'system', actorId: 'business-payments-sync' },
              'escrow_agreement',
              saved.id,
              row.status,
              saved.status,
            );
            result.changed += 1;
          }
        }
      } catch (error) {
        result.errors += 1;
        log.warn({ err: error, escrowId: row.id }, 'n3xt_escrow_poll_failed');
      }
    }
  }

  private async storeRemoteEscrow(
    accountId: string,
    remote: ProviderEscrow,
    open: EscrowAgreementRow[],
  ): Promise<boolean> {
    const existing = await this.deps.escrows.findByProviderId(accountId, remote.providerProgrammableId);
    const local =
      existing ??
      open.find(
        (row) =>
          !row.providerProgrammableId &&
          remote.amountCents === row.amountBase &&
          descriptionHasRhezaRef(remote.description, row.id),
      ) ??
      null;
    if (local) {
      const saved = await this.applyRemoteEscrow(local, remote);
      if (saved.status !== local.status) {
        await this.auditStatus(
          { actorType: 'system', actorId: 'business-payments-sync' },
          'escrow_agreement',
          saved.id,
          local.status,
          saved.status,
        );
        return true;
      }
      return false;
    }
    await this.deps.escrows.upsertObserved({
      accountId,
      role: remote.role,
      counterpartyBusinessRef: remote.counterpartyBusinessRef,
      counterpartyName: remote.counterpartyName,
      providerProgrammableId: remote.providerProgrammableId,
      providerContractId: remote.providerContractId,
      providerDeliveryId: remote.providerDeliveryId,
      providerCancellationId: remote.providerCancellationId,
      amountBase: remote.amountCents,
      status: remote.status,
      providerStatus: remote.providerStatus,
      description: remote.description,
      metadata: {
        initiatedLocally: false,
        payerInitiated: remote.payerInitiated,
        ...(remote.feeCents ? { feeCents: remote.feeCents } : {}),
      },
    });
    return true;
  }

  private async applyRemoteEscrow(row: EscrowAgreementRow, remote: ProviderEscrow): Promise<EscrowAgreementRow> {
    return this.deps.escrows.save(row.id, {
      status: remote.status,
      providerStatus: remote.providerStatus,
      providerProgrammableId: remote.providerProgrammableId,
      providerContractId: remote.providerContractId,
      providerDeliveryId: remote.providerDeliveryId,
      providerCancellationId: remote.providerCancellationId,
      counterpartyName: remote.counterpartyName,
      failureReason: null,
      metadata: {
        payerInitiated: remote.payerInitiated,
        ...(remote.feeCents ? { feeCents: remote.feeCents } : {}),
      },
    });
  }

  private async claimPayment(input: {
    accountId: string;
    idempotencyKey: string;
    cents: string;
    counterparty: { businessRef: string; name: string | null };
    walletRef: string;
    description: string;
  }): Promise<BusinessPaymentRow> {
    const existing = await this.deps.payments.findByIdempotency(input.accountId, input.idempotencyKey);
    if (existing) {
      this.assertSamePayment(existing, input.cents, input.counterparty.businessRef, input.walletRef);
      if (existing.status !== 'created') {
        return existing;
      }
    }
    const id = existing?.id ?? randomUUID();
    const inserted =
      existing ??
      (await this.deps.payments.insert({
        id,
        accountId: input.accountId,
        kind: 'instant',
        direction: 'out',
        counterpartyBusinessRef: input.counterparty.businessRef,
        counterpartyName: input.counterparty.name,
        senderWalletRef: input.walletRef,
        amountBase: input.cents,
        description: withRef(id, input.description),
        idempotencyKey: input.idempotencyKey,
      }));
    const row = inserted ?? (await this.deps.payments.findByIdempotency(input.accountId, input.idempotencyKey));
    if (!row) {
      throw new ConflictError('Payment could not be claimed');
    }
    if (row.status !== 'created') {
      return row;
    }
    const claimed = await this.deps.payments.compareAndSetStatus(row.id, 'created', 'submitted');
    if (!claimed) {
      const current = await this.deps.payments.findById(row.id);
      if (!current) {
        throw new ConflictError('Payment could not be claimed');
      }
      return current;
    }
    await this.auditStatus(
      { actorType: 'system', actorId: 'business-payments' },
      'business_payment',
      claimed.id,
      'created',
      'submitted',
    );
    return claimed;
  }

  private async claimEscrow(input: {
    accountId: string;
    idempotencyKey: string;
    cents: string;
    counterparty: { businessRef: string; name: string | null };
    role: 'payer' | 'recipient';
    description: string;
    tradeRef: string | null;
    milestoneRef: string | null;
  }): Promise<EscrowAgreementRow> {
    const existing = await this.deps.escrows.findByIdempotency(input.accountId, input.idempotencyKey);
    if (existing) {
      if (existing.amountBase !== input.cents || existing.counterpartyBusinessRef !== input.counterparty.businessRef || existing.role !== input.role) {
        throw new ConflictError('Idempotency key was already used for a different escrow');
      }
      if (existing.status !== 'created') {
        return existing;
      }
    }
    const id = existing?.id ?? randomUUID();
    const inserted =
      existing ??
      (await this.deps.escrows.insert({
        id,
        accountId: input.accountId,
        role: input.role,
        counterpartyBusinessRef: input.counterparty.businessRef,
        counterpartyName: input.counterparty.name,
        tradeRef: input.tradeRef,
        milestoneRef: input.milestoneRef,
        amountBase: input.cents,
        description: withRef(id, input.description),
        idempotencyKey: input.idempotencyKey,
        metadata: { initiatedLocally: true, payerInitiated: input.role === 'payer' },
      }));
    const row = inserted ?? (await this.deps.escrows.findByIdempotency(input.accountId, input.idempotencyKey));
    if (!row) {
      throw new ConflictError('Escrow could not be claimed');
    }
    if (row.status !== 'created') {
      return row;
    }
    const claimed = await this.deps.escrows.compareAndSetStatus(row.id, 'created', 'submitted');
    if (!claimed) {
      const current = await this.deps.escrows.findById(row.id);
      if (!current) {
        throw new ConflictError('Escrow could not be claimed');
      }
      return current;
    }
    await this.auditStatus(
      { actorType: 'system', actorId: 'business-payments' },
      'escrow_agreement',
      claimed.id,
      'created',
      'submitted',
    );
    return claimed;
  }

  private assertSamePayment(
    existing: BusinessPaymentRow,
    cents: string,
    businessRef: string,
    walletRef: string,
  ): void {
    if (
      existing.amountBase !== cents ||
      (existing.counterpartyBusinessRef && existing.counterpartyBusinessRef !== businessRef) ||
      (existing.senderWalletRef && existing.senderWalletRef !== walletRef)
    ) {
      throw new ConflictError('Idempotency key was already used for a different payment');
    }
  }

  private async settlePaymentFailure(
    row: BusinessPaymentRow,
    error: unknown,
    actor: Actor,
  ): Promise<SendResult<BusinessPaymentRow>> {
    if (error instanceof N3xtApiError && !error.sent) {
      await this.deps.payments.compareAndSetStatus(row.id, 'submitted', 'created');
      await this.auditStatus(actor, 'business_payment', row.id, 'submitted', 'created');
      throw new BusinessPaymentsError('n3xt_unavailable', 'N3XT could not be reached. The payment was not sent.', 503);
    }
    if (error instanceof N3xtApiError && error.outcome === 'rejected') {
      const failed = await this.deps.payments.saveOutcome(row.id, {
        status: 'failed',
        failureReason: error.message,
      });
      await this.auditStatus(actor, 'business_payment', failed.id, 'submitted', 'failed');
      throw new BusinessPaymentsError('n3xt_rejected', error.message, 422);
    }
    const unknown = await this.deps.payments.saveOutcome(row.id, {
      status: 'unknown',
      failureReason: 'N3XT did not confirm the payment',
    });
    await this.auditStatus(actor, 'business_payment', unknown.id, 'submitted', 'unknown');
    this.invalidate(row.accountId);
    return { record: unknown, replay: false, uncertain: true };
  }

  private async settleEscrowFailure(
    row: EscrowAgreementRow,
    error: unknown,
    actor: Actor,
  ): Promise<SendResult<EscrowAgreementRow>> {
    if (error instanceof N3xtApiError && !error.sent) {
      await this.deps.escrows.compareAndSetStatus(row.id, 'submitted', 'created');
      await this.auditStatus(actor, 'escrow_agreement', row.id, 'submitted', 'created');
      throw new BusinessPaymentsError('n3xt_unavailable', 'N3XT could not be reached. The escrow was not sent.', 503);
    }
    if (error instanceof N3xtApiError && error.outcome === 'rejected') {
      const failed = await this.deps.escrows.save(row.id, {
        status: 'failed',
        failureReason: error.message,
      });
      await this.auditStatus(actor, 'escrow_agreement', failed.id, 'submitted', 'failed');
      throw new BusinessPaymentsError('n3xt_rejected', error.message, 422);
    }
    const unknown = await this.deps.escrows.save(row.id, {
      status: 'unknown',
      failureReason: 'N3XT did not confirm the escrow',
    });
    await this.auditStatus(actor, 'escrow_agreement', unknown.id, 'submitted', 'unknown');
    this.invalidate(row.accountId);
    return { record: unknown, replay: false, uncertain: true };
  }

  private async readEscrowBack(
    provider: BusinessPaymentsProvider,
    id: string,
    providerProgrammableId: string,
  ): Promise<EscrowAgreementRow> {
    try {
      const remote = await provider.getEscrow(providerProgrammableId);
      const current = await this.mustEscrow(id);
      if (!remote) {
        return this.deps.escrows.save(id, { status: 'unknown', failureReason: 'N3XT did not return the escrow' });
      }
      return this.applyRemoteEscrow(current, remote);
    } catch (error) {
      log.warn({ err: error, escrowId: id }, 'escrow_read_after_create_failed');
      return this.deps.escrows.save(id, {
        status: 'unknown',
        failureReason: 'N3XT did not confirm the escrow',
      });
    }
  }

  private async dispatchEscrowAction(
    provider: BusinessPaymentsProvider,
    link: LiveLink,
    row: EscrowAgreementRow,
    action: 'accept' | 'decline' | 'fulfil' | 'cancel',
    walletRef: string | undefined,
  ): Promise<void> {
    if (!row.providerProgrammableId) {
      throw new BusinessPaymentsError('escrow_not_ready', 'This escrow has no N3XT record yet', 409);
    }
    if (action === 'accept' || action === 'decline') {
      await this.respond(provider, link, row, action, walletRef);
      return;
    }
    if (action === 'fulfil') {
      await this.fulfil(provider, row);
      return;
    }
    await this.cancel(provider, row);
  }

  private async respond(
    provider: BusinessPaymentsProvider,
    link: LiveLink,
    row: EscrowAgreementRow,
    action: 'accept' | 'decline',
    walletRef: string | undefined,
  ): Promise<void> {
    if (row.status !== 'pending_acceptance' || row.metadata.initiatedLocally === true) {
      throw new BusinessPaymentsError('escrow_not_ready', 'This escrow is not waiting for the other business', 409);
    }
    if (!row.providerContractId) {
      throw new BusinessPaymentsError('escrow_not_ready', 'This escrow has no contract to answer', 409);
    }
    if (action === 'decline') {
      await provider.respondToEscrow({ contractId: row.providerContractId, decision: 'declined' });
      return;
    }
    const wallet = await this.requireWallet(link, walletRef, null);
    await provider.respondToEscrow({
      contractId: row.providerContractId,
      decision: 'accepted',
      walletSide: row.role === 'recipient' ? 'recipient' : 'sender',
      walletRef: wallet.ref,
    });
  }

  private async fulfil(provider: BusinessPaymentsProvider, row: EscrowAgreementRow): Promise<void> {
    if (!row.providerProgrammableId) {
      throw new BusinessPaymentsError('escrow_not_ready', 'This escrow has no N3XT record yet', 409);
    }
    if (row.role === 'recipient' && row.status === 'locked') {
      await provider.fulfilEscrow({
        moneyflowId: row.providerProgrammableId,
        deliveryId: row.providerDeliveryId,
        as: 'recipient',
      });
      return;
    }
    if (row.role === 'payer' && row.status === 'fulfillment_pending') {
      await provider.fulfilEscrow({
        moneyflowId: row.providerProgrammableId,
        deliveryId: row.providerDeliveryId,
        as: 'payer',
      });
      return;
    }
    if (row.role === 'payer' && row.status === 'locked') {
      throw new BusinessPaymentsError(
        'escrow_not_ready',
        'The other business confirms delivery before the funds can be released.',
        409,
      );
    }
    throw new BusinessPaymentsError('escrow_not_ready', 'This escrow cannot be released from its current status.', 409);
  }

  private async cancel(provider: BusinessPaymentsProvider, row: EscrowAgreementRow): Promise<void> {
    if (!row.providerProgrammableId) {
      throw new BusinessPaymentsError('escrow_not_ready', 'This escrow has no N3XT record yet', 409);
    }
    if (row.status === 'pending_acceptance' && row.metadata.initiatedLocally === true) {
      await provider.cancelEscrow({
        moneyflowId: row.providerProgrammableId,
        contractId: row.providerContractId,
        cancellationId: row.providerCancellationId,
        phase: 'contract',
        decision: 'cancelled',
      });
      return;
    }
    if (row.status === 'pending_acceptance') {
      await provider.cancelEscrow({
        moneyflowId: row.providerProgrammableId,
        contractId: row.providerContractId,
        cancellationId: null,
        phase: 'contract',
        decision: 'declined',
      });
      return;
    }
    if (
      (row.status === 'locked' || row.status === 'fulfillment_pending') &&
      row.metadata.cancellationRequestedBy === 'us'
    ) {
      return;
    }
    if (row.status === 'locked' || row.status === 'fulfillment_pending') {
      await provider.cancelEscrow({
        moneyflowId: row.providerProgrammableId,
        contractId: row.providerContractId,
        cancellationId: row.providerCancellationId,
        phase: 'request_cancellation',
        decision: 'cancelled',
      });
      return;
    }
    if (row.status === 'cancellation_pending' && row.metadata.cancellationRequestedBy !== 'us') {
      await provider.cancelEscrow({
        moneyflowId: row.providerProgrammableId,
        contractId: row.providerContractId,
        cancellationId: row.providerCancellationId,
        phase: 'accept_cancellation',
        decision: 'cancelled',
      });
      return;
    }
    if (row.status === 'cancellation_pending') {
      throw new BusinessPaymentsError(
        'escrow_not_ready',
        'Waiting for the other business to accept the cancellation.',
        409,
      );
    }
    throw new BusinessPaymentsError('escrow_not_ready', 'This escrow cannot be cancelled from its current status.', 409);
  }

  private escrowActionAlreadyDone(
    row: EscrowAgreementRow,
    action: 'accept' | 'decline' | 'fulfil' | 'cancel',
  ): boolean {
    if (action === 'accept') {
      return row.status === 'locked' || row.status === 'fulfillment_pending' || row.status === 'completed';
    }
    if (action === 'decline' || action === 'cancel') {
      return row.status === 'cancelled';
    }
    return row.status === 'completed';
  }

  private async refreshEscrow(link: LiveLink, row: EscrowAgreementRow): Promise<EscrowAgreementRow> {
    if (!row.providerProgrammableId) {
      return row;
    }
    try {
      const remote = await this.deps.providerFor(link.alias).getEscrow(row.providerProgrammableId);
      if (!remote) {
        return row;
      }
      return this.applyRemoteEscrow(row, remote);
    } catch (error) {
      if (error instanceof N3xtApiError) {
        throw new BusinessPaymentsError('n3xt_unavailable', 'N3XT could not be reached', 503);
      }
      throw error;
    }
  }

  private async mustEscrow(id: string): Promise<EscrowAgreementRow> {
    const row = await this.deps.escrows.findById(id);
    if (!row) {
      throw new NotFoundError('Escrow not found');
    }
    return row;
  }

  private async requireWallet(link: LiveLink, requested: string | undefined, debitCents: string | null): Promise<BusinessWallet> {
    const wallets = await this.wallets(link, true);
    const wallet = requested
      ? wallets.find((item) => item.ref === requested)
      : (link.defaultWalletRef ? wallets.find((item) => item.ref === link.defaultWalletRef) : undefined) ?? wallets[0];
    if (!wallet) {
      throw new BusinessPaymentsError(
        'wallet_not_found',
        requested ? 'That wallet is not on the linked business' : 'The linked business has no USD wallet',
        422,
      );
    }
    if (debitCents !== null && BigInt(wallet.availableCents) < BigInt(debitCents)) {
      throw new BusinessPaymentsError('insufficient_balance', 'Amount is above the available balance', 422);
    }
    return wallet;
  }

  private async wallets(link: LiveLink, force: boolean): Promise<readonly BusinessWallet[]> {
    const cached = this.walletCache.get(link.accountId);
    if (!force && cached && this.deps.now() - cached.at < CACHE_MS) {
      return cached.wallets;
    }
    try {
      const wallets = await this.deps.providerFor(link.alias).listWallets();
      this.walletCache.set(link.accountId, { at: this.deps.now(), wallets });
      return wallets;
    } catch (error) {
      if (error instanceof N3xtApiError) {
        throw new BusinessPaymentsError('n3xt_unavailable', 'N3XT could not be reached', 503);
      }
      throw error;
    }
  }

  private async requireCounterparty(
    accountId: string,
    recipientAccountId: string,
  ): Promise<{ businessRef: string; name: string | null }> {
    if (recipientAccountId === accountId) {
      throw new BusinessPaymentsError('invalid_counterparty', 'A business cannot pay itself', 422);
    }
    const connection = await this.deps.connections.find(recipientAccountId, PROVIDER, CAPABILITY);
    if (!connection || connection.status !== ProviderConnectionStatus.Active || !connection.externalRef) {
      throw new BusinessPaymentsError(
        'counterparty_not_linked',
        'That business is not linked for payments',
        422,
      );
    }
    const account = await this.deps.accounts.findById(recipientAccountId);
    return {
      businessRef: connection.externalRef,
      name: textMeta(connection.metadata, 'businessName') ?? account?.displayName ?? null,
    };
  }

  private async requireLink(accountId: string): Promise<LiveLink> {
    const link = await this.linkFor(accountId);
    if (!link) {
      throw new BusinessPaymentsError('n3xt_not_linked', 'This account is not linked to N3XT', 409);
    }
    return link;
  }

  private async linkFor(accountId: string): Promise<LiveLink | null> {
    const connection = await this.deps.connections.find(accountId, PROVIDER, CAPABILITY);
    if (!connection || connection.status !== ProviderConnectionStatus.Active || !connection.externalRef) {
      return null;
    }
    return {
      accountId,
      businessRef: connection.externalRef,
      alias: aliasOf(connection),
      businessName: textMeta(connection.metadata, 'businessName'),
      defaultWalletRef: textMeta(connection.metadata, 'defaultWalletRef'),
      connection,
    };
  }

  private assertMoneyMovement(): void {
    if (!this.deps.moneyMovementEnabled()) {
      throw new BusinessPaymentsError('money_movement_disabled', 'Business payments are turned off', 403);
    }
  }

  private fresh(accountId: string): boolean {
    const at = this.syncedAt.get(accountId);
    return at !== undefined && this.deps.now() - at < CACHE_MS;
  }

  private invalidate(accountId: string): void {
    this.syncedAt.delete(accountId);
    this.walletCache.delete(accountId);
  }

  private async audit(input: RecordAuditInput): Promise<void> {
    await this.deps.audit.record(input);
  }

  private async auditStatus(
    actor: Actor,
    resourceType: string,
    resourceId: string,
    from: string,
    to: string,
  ): Promise<void> {
    if (from === to) {
      return;
    }
    await this.audit({
      actorType: actor.actorType,
      actorId: actor.actorId,
      ipAddress: actor.ipAddress,
      action: `${resourceType}.status`,
      resourceType,
      resourceId,
      changes: { from, to },
    });
  }
}

export const businessPaymentsService = new BusinessPaymentsService();
