/**
 * Standing fiat deposit accounts, card-onramp destination, payout destinations
 * and tracked payouts. Privy shapes stay in the adapter; this service owns
 * capability gates, persistence and the movement state machine.
 */
import { AppError } from '../errors/app.error.js';
import { isProviderEnabled } from '../adapters/registry.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { encryptField, decryptField } from '../lib/field-encryption.js';
import { CHAIN_BASE, primaryChain } from '../lib/chains.js';
import { requireToken } from '../lib/tokens.js';
import { formatMoney, moneyFromDecimalString, type Money } from '../domain/money.js';
import {
  assertCanTransitionMovement,
  canTransitionMovement,
  isRedundantMovementTransition,
  type MovementTransitionReason,
} from '../domain/movement-state.js';
import {
  getPrivyFiatAdapter,
  type DepositInstructions,
  type PrivyFiatWebhookEvent,
  type ProviderDepositAccount,
} from '../adapters/privy/privy-fiat.adapter.js';
import {
  mapDepositStage,
  mapPayoutActionStatus,
  normaliseFiatCurrency,
} from '../adapters/privy/privy-fiat-map.js';
import type { BankAccountRail } from '../adapters/contracts/bank-account.provider.js';
import type { BankTransferInstruction } from '../adapters/contracts/common.js';
import { fiatDepositAccountsRepo } from '../db/repositories/fiat-deposit-accounts.repo.js';
import { fiatPayoutAccountsRepo } from '../db/repositories/fiat-payout-accounts.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { ledgerRepo } from '../db/repositories/ledger.repo.js';
import { privyIdentitiesRepo } from '../db/repositories/privy-identities.repo.js';
import { providerConnectionsRepo } from '../db/repositories/provider-connections.repo.js';
import {
  AccountAccessRole,
  AccountType,
  FiatAccountStatus,
  FiatDepositAccount,
  FiatPayoutAccount,
  LedgerEventType,
  MovementCapability,
  MovementStatus,
  ProviderCapability,
  VerificationStatus,
  WalletAction,
  WalletActionKind,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { auditService } from './audit.service.js';
import { ledgerService } from './ledger.service.js';
import { isQueueProcessingEnabled, publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';

const PROVIDER = 'privy';

export class FiatError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'FiatError';
  }
}

export interface DepositAccountView {
  readonly id: string;
  readonly currency: string;
  readonly rail: string;
  readonly status: FiatAccountStatus;
  readonly reusable: boolean;
  readonly destination: { readonly asset: string; readonly chain: string };
  readonly display: Record<string, unknown>;
  readonly instruction: BankTransferInstruction | null;
}

export interface PayoutAccountView {
  readonly id: string;
  readonly currency: string;
  readonly rail: string;
  readonly country: string | null;
  readonly holderName: string | null;
  readonly maskedIdentifier: string;
  readonly status: FiatAccountStatus;
  readonly verificationStatus: VerificationStatus;
}

export interface WalletActionView {
  readonly id: string;
  readonly kind: WalletActionKind;
  readonly status: MovementStatus;
  readonly providerStatus: string | null;
  readonly amount: string | null;
  readonly asset: string | null;
  readonly decimals: number | null;
  readonly txHash: string | null;
  readonly failureReason: string | null;
  readonly retryable: boolean;
  readonly createdAt: Date;
  readonly confirmedAt: Date | null;
}

export interface CardOnrampDestination {
  readonly destination: { readonly chain: string; readonly asset: string; readonly address: string };
  readonly source: { readonly assets: readonly string[] };
  readonly environment: 'sandbox' | 'production';
}

export interface RegisterPayoutAccountInput {
  readonly userId: string;
  readonly accountId: string;
  readonly rail: BankAccountRail;
  readonly currency: string;
  readonly countryCode: string;
  readonly accountHolderName: string;
  readonly bankName?: string;
  readonly details: Readonly<Record<string, string>>;
  readonly address?: Readonly<Record<string, string>>;
  readonly idempotencyKey?: string;
}

export interface CreatePayoutInput {
  readonly userId: string;
  readonly accountId: string;
  readonly payoutAccountId: string;
  readonly amount: string;
  readonly asset?: string;
  readonly userToken: string;
  readonly idempotencyKey: string;
}

function assertProviderReady(): void {
  if (!isStubMode() && !isProviderEnabled(PROVIDER)) {
    throw new FiatError('provider_disabled', 'Privy is not enabled for this deployment', 503);
  }
}

function settlementChain(): string {
  const chain = primaryChain();
  return chain.isTestnet ? CHAIN_BASE : chain.caip2;
}

function encryptDetails(value: unknown): string {
  return encryptField(JSON.stringify(value));
}

function decryptInstructions(encoded: string | null): DepositInstructions | null {
  if (!encoded) {
    return null;
  }
  const parsed = JSON.parse(decryptField(encoded)) as DepositInstructions;
  return parsed;
}

function toBankInstruction(
  account: FiatDepositAccount,
  instructions: DepositInstructions | null,
): BankTransferInstruction {
  return {
    kind: 'bank_transfer',
    expiresAt: account.expiresAt,
    amount: getPrivyFiatAdapter().emptyStandingAmount(account.currency),
    accountName: instructions?.accountName ?? (account.displaySummary.holderName as string | null) ?? null,
    accountNumber: instructions?.accountNumber ?? null,
    bankName: instructions?.bankName ?? (account.displaySummary.bankName as string | null) ?? null,
    routingNumber: instructions?.routingNumber ?? null,
    iban: instructions?.iban ?? null,
    bic: instructions?.bic ?? null,
    ifsc: null,
    reference: null,
    reusable: account.reusable,
  };
}

function toDepositView(account: FiatDepositAccount, reveal: boolean): DepositAccountView {
  const instructions = reveal ? decryptInstructions(account.detailsEncrypted) : null;
  return {
    id: account.id,
    currency: account.currency,
    rail: account.rail,
    status: account.status,
    reusable: account.reusable,
    destination: { asset: account.destinationAsset, chain: account.destinationChain },
    display: account.displaySummary,
    instruction: reveal ? toBankInstruction(account, instructions) : null,
  };
}

function toPayoutView(account: FiatPayoutAccount): PayoutAccountView {
  return {
    id: account.id,
    currency: account.currency,
    rail: account.rail,
    country: account.country,
    holderName: account.holderName,
    maskedIdentifier: account.maskedIdentifier,
    status: account.status,
    verificationStatus: account.verificationStatus,
  };
}

function toActionView(action: WalletAction): WalletActionView {
  return {
    id: action.id,
    kind: action.kind,
    status: action.status,
    providerStatus: action.providerStatus,
    amount: action.amount ? formatMoney(action.amount) : null,
    asset: action.amount?.asset ?? null,
    decimals: action.amount?.decimals ?? null,
    txHash: action.txHash,
    failureReason: action.failureReason,
    retryable: action.metadata.retryable === true,
    createdAt: action.createdAt,
    confirmedAt: action.confirmedAt,
  };
}

function planTransition(from: MovementStatus, to: MovementStatus): MovementStatus[] {
  if (isRedundantMovementTransition(from, to)) {
    return [];
  }
  if (canTransitionMovement(from, to)) {
    return [to];
  }
  if (
    canTransitionMovement(from, MovementStatus.Pending) &&
    canTransitionMovement(MovementStatus.Pending, to)
  ) {
    return [MovementStatus.Pending, to];
  }
  if (
    canTransitionMovement(from, MovementStatus.Submitted) &&
    canTransitionMovement(MovementStatus.Submitted, to)
  ) {
    return [MovementStatus.Submitted, to];
  }
  assertCanTransitionMovement(from, to, 'reconciliation');
  return [to];
}

export class FiatService {
  async ensureDepositAccount(input: {
    readonly userId: string;
    readonly accountId: string;
    readonly currency?: string;
  }): Promise<DepositAccountView> {
    const { wallet } = await this.requireMoneyContext(input, MovementCapability.FiatIn);
    const currency = normaliseFiatCurrency(input.currency ?? 'USD');
    const chain = settlementChain();
    const existing = await fiatDepositAccountsRepo.findStanding(input.accountId, currency, chain);
    if (existing?.status === FiatAccountStatus.Active && existing.detailsEncrypted) {
      return toDepositView(existing, true);
    }

    const created = await getPrivyFiatAdapter().createDepositAccount({
      walletId: wallet.externalWalletId!,
      currency,
      destinationAsset: 'USDC',
      destinationChain: chain,
      idempotencyKey: `deposit-${input.accountId}-${currency}-${chain}`,
    });
    const persisted = await this.persistDepositAccount({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      remote: created,
    });
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'fiat.deposit_account_ensured',
      resourceType: 'fiat_deposit_account',
      resourceId: persisted.id,
      changes: { currency, chain, provider_ref: created.ref.id },
    });
    return toDepositView(persisted, true);
  }

  async listDepositAccounts(input: {
    readonly userId: string;
    readonly accountId: string;
  }): Promise<readonly DepositAccountView[]> {
    const access = await accountService.requireAccess(
      input.userId,
      input.accountId,
      AccountAccessRole.Viewer,
    );
    const reveal = accountService.roleMeets(access.role, AccountAccessRole.Admin);
    const rows = await fiatDepositAccountsRepo.listByAccountId(input.accountId);
    return rows.map((row) => toDepositView(row, reveal));
  }

  async cardOnrampDestination(input: {
    readonly userId: string;
    readonly accountId: string;
  }): Promise<CardOnrampDestination> {
    const { wallet } = await this.requireMoneyContext(input, MovementCapability.FiatIn);
    const destination = getPrivyFiatAdapter().cardOnrampDestination(wallet.address);
    return {
      destination: {
        chain: destination.chain,
        asset: destination.asset,
        address: destination.address,
      },
      source: { assets: destination.sourceAssets },
      environment: destination.environment,
    };
  }

  async registerPayoutAccount(input: RegisterPayoutAccountInput): Promise<PayoutAccountView> {
    const { subjectId, subjectKind } = await this.requireMoneyContext(
      input,
      MovementCapability.FiatOut,
    );
    if ((input.rail === 'us_ach' || input.rail === 'us_wire' || input.rail === 'swift') && !input.address) {
      throw new FiatError('address_required', 'A holder address is required for this rail', 422);
    }
    const currency = normaliseFiatCurrency(input.currency);
    const remote = await getPrivyFiatAdapter().registerExternalAccount({
      subjectId,
      subjectKind,
      rail: input.rail,
      currency,
      countryCode: input.countryCode.toUpperCase(),
      accountHolderName: input.accountHolderName,
      bankName: input.bankName,
      details: input.details,
      address: input.address,
      idempotencyKey: input.idempotencyKey ?? `payout-account-${input.accountId}-${input.rail}-${currency}`,
    });
    const persisted = await fiatPayoutAccountsRepo.upsert({
      accountId: input.accountId,
      userId: input.userId,
      provider: PROVIDER,
      providerRef: remote.ref.id,
      rail: remote.rail,
      currency: remote.currency,
      country: input.countryCode.toUpperCase(),
      holderName: remote.holderName ?? input.accountHolderName,
      maskedIdentifier: remote.maskedIdentifier,
      detailsEncrypted: encryptDetails(input.details),
      verificationStatus: VerificationStatus.Approved,
      status: FiatAccountStatus.Active,
      metadata: {
        bank_name: remote.bankName,
        last_4: remote.last4,
      },
    });
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'fiat.payout_account_registered',
      resourceType: 'fiat_payout_account',
      resourceId: persisted.id,
      changes: { rail: persisted.rail, currency: persisted.currency, masked: persisted.maskedIdentifier },
    });
    return toPayoutView(persisted);
  }

  async listPayoutAccounts(input: {
    readonly userId: string;
    readonly accountId: string;
  }): Promise<readonly PayoutAccountView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const rows = await fiatPayoutAccountsRepo.listByAccountId(input.accountId);
    return rows.map(toPayoutView);
  }

  async createPayout(input: CreatePayoutInput): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const { wallet } = await this.requireMoneyContext(input, MovementCapability.FiatOut);
    if (!input.userToken) {
      throw new FiatError(
        'user_authorization_required',
        'A Privy user access token is required to pay out from this wallet',
        403,
      );
    }
    const destination = await fiatPayoutAccountsRepo.findById(input.payoutAccountId);
    if (!destination || destination.accountId !== input.accountId) {
      throw new FiatError('payout_account_not_found', 'Payout destination was not found', 404);
    }
    if (destination.status !== FiatAccountStatus.Active || !destination.providerRef) {
      throw new FiatError('payout_account_inactive', 'Payout destination is not active', 409);
    }

    const chain = settlementChain();
    const token = requireToken(chain, input.asset ?? 'USDC');
    const amount = moneyFromDecimalString(input.amount, token.decimals, token.symbol);

    const existing = await walletActionsRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      return toActionView(existing);
    }

    const created = await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: PROVIDER,
      kind: WalletActionKind.FiatPayout,
      chain,
      amount,
      status: MovementStatus.Created,
      fiatPayoutAccountId: destination.id,
      idempotencyKey: input.idempotencyKey,
      metadata: { retryable: false },
    });

    let remote;
    try {
      remote = await getPrivyFiatAdapter().createPayout({
        walletId: wallet.externalWalletId!,
        fiatAccountId: destination.providerRef,
        amount,
        chain,
        authorization: { userToken: input.userToken },
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error) {
      const failed = await walletActionsRepo.update({
        id: created.id,
        status: MovementStatus.Failed,
        failureReason: error instanceof Error ? error.message : 'payout_submit_failed',
        metadata: { retryable: false, outcome: 'unknown' },
      });
      return toActionView(failed);
    }

    const mapped = mapPayoutActionStatus(remote.status);
    const next = await this.applyActionStatus(created, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.status,
      providerActionId: remote.id,
      amount: remote.sourceAmount ?? amount,
      failureReason: remote.failureReason,
      metadata: {
        retryable: remote.retryable,
        on_chain_confirmed: remote.onChainConfirmed,
      },
    });
    await fiatPayoutAccountsRepo.touchLastUsed(destination.id);
    await this.enqueuePayoutPoll(next);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'fiat.payout_created',
      resourceType: 'wallet_action',
      resourceId: next.id,
      changes: { provider_action_id: remote.id, status: next.status },
    });
    return toActionView(next);
  }

  async getPayout(input: {
    readonly userId: string;
    readonly accountId: string;
    readonly actionId: string;
  }): Promise<WalletActionView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const action = await walletActionsRepo.findById(input.actionId);
    if (!action || action.accountId !== input.accountId || action.kind !== WalletActionKind.FiatPayout) {
      throw new FiatError('payout_not_found', 'Payout was not found', 404);
    }
    return toActionView(action);
  }

  async listPayouts(input: {
    readonly userId: string;
    readonly accountId: string;
  }): Promise<readonly WalletActionView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const rows = await walletActionsRepo.listByAccountId(input.accountId, WalletActionKind.FiatPayout);
    return rows.map(toActionView);
  }

  async refreshPayout(actionId: string): Promise<WalletAction | null> {
    const action = await walletActionsRepo.findById(actionId);
    if (!action || action.kind !== WalletActionKind.FiatPayout || !action.providerActionId) {
      return action;
    }
    if (
      action.status === MovementStatus.Confirmed ||
      action.status === MovementStatus.Failed ||
      action.status === MovementStatus.Cancelled ||
      action.status === MovementStatus.Expired
    ) {
      return action;
    }
    const wallet = action.walletId ? await walletsRepo.findById(action.walletId) : null;
    if (!wallet?.externalWalletId) {
      return action;
    }
    const remote = await getPrivyFiatAdapter().getWalletAction(wallet.externalWalletId, action.providerActionId);
    if (!remote) {
      return action;
    }
    const mapped = mapPayoutActionStatus(remote.status);
    return this.applyActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.status,
      providerActionId: remote.id,
      amount: remote.sourceAmount ?? action.amount,
      failureReason: remote.failureReason,
      metadata: {
        ...action.metadata,
        retryable: remote.retryable,
        on_chain_confirmed: remote.onChainConfirmed,
      },
    });
  }

  async applyPrivyEvent(event: PrivyFiatWebhookEvent): Promise<boolean> {
    if (event.kind === 'deposit') {
      return this.applyDepositEvent(event);
    }
    return this.applyPayoutEvent(event);
  }

  private async applyDepositEvent(
    event: Extract<PrivyFiatWebhookEvent, { kind: 'deposit' }>,
  ): Promise<boolean> {
    const depositAccount = await fiatDepositAccountsRepo.findByProviderRef(PROVIDER, event.depositAccountId);
    const wallet = await walletsRepo.findByExternalWalletId(event.walletId);
    if (!depositAccount && !wallet) {
      return false;
    }
    const accountId = depositAccount?.accountId ?? wallet?.accountId;
    const userId = depositAccount?.userId ?? wallet?.userId;
    if (!accountId || !userId) {
      return false;
    }

    const providerActionId =
      event.providerDepositId ?? `unassigned:${event.depositAccountId}:${event.stage}`;
    let action = await walletActionsRepo.findByProviderActionId(PROVIDER, providerActionId);
    if (!action) {
      action = await walletActionsRepo.create({
        accountId,
        userId,
        walletId: depositAccount?.walletId ?? wallet?.id ?? null,
        provider: PROVIDER,
        providerActionId,
        kind: WalletActionKind.FiatDeposit,
        chain: event.chain ?? depositAccount?.destinationChain ?? null,
        amount: event.destinationAmount ?? event.sourceAmount,
        targetAmount: event.sourceAmount,
        targetChain: null,
        status: MovementStatus.Created,
        fiatDepositAccountId: depositAccount?.id ?? null,
        metadata: {
          payment_rail: event.paymentRail,
          sender_name: event.senderName,
        },
      });
    }

    const mapped = mapDepositStage(event.stage);
    await this.applyActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: event.stage,
      providerActionId,
      amount: event.destinationAmount ?? event.sourceAmount ?? action.amount,
      targetAmount: event.sourceAmount ?? action.targetAmount,
      txHash: event.txHash,
      failureReason: event.failureReason,
      metadata: {
        ...action.metadata,
        payment_rail: event.paymentRail ?? action.metadata.payment_rail,
        sender_name: event.senderName ?? action.metadata.sender_name,
        retryable: false,
      },
    });
    return true;
  }

  private async applyPayoutEvent(
    event: Extract<PrivyFiatWebhookEvent, { kind: 'payout' }>,
  ): Promise<boolean> {
    let action = await walletActionsRepo.findByProviderActionId(PROVIDER, event.actionId);
    if (!action && event.walletId) {
      const wallet = await walletsRepo.findByExternalWalletId(event.walletId);
      if (!wallet) {
        return false;
      }
      action = await walletActionsRepo.create({
        accountId: wallet.accountId,
        userId: wallet.userId,
        walletId: wallet.id,
        provider: PROVIDER,
        providerActionId: event.actionId,
        kind: WalletActionKind.FiatPayout,
        chain: event.chain,
        amount: event.sourceAmount,
        status: MovementStatus.Created,
        metadata: { retryable: event.retryable, on_chain_confirmed: event.onChainConfirmed },
      });
    }
    if (!action) {
      return false;
    }
    const mapped = mapPayoutActionStatus(event.stage);
    await this.applyActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: event.stage,
      providerActionId: event.actionId,
      amount: event.sourceAmount ?? action.amount,
      failureReason: event.failureReason,
      metadata: {
        ...action.metadata,
        retryable: event.retryable,
        on_chain_confirmed: event.onChainConfirmed,
      },
    });
    return true;
  }

  private async applyActionStatus(
    action: WalletAction,
    input: {
      target: MovementStatus;
      reason: MovementTransitionReason;
      providerStatus: string;
      providerActionId?: string | null;
      amount?: Money | null;
      targetAmount?: Money | null;
      txHash?: string | null;
      failureReason?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<WalletAction> {
    const steps = planTransition(action.status, input.target);
    let current = action;
    for (const status of steps) {
      const reason = status === input.target ? input.reason : 'provider_accepted';
      assertCanTransitionMovement(current.status, status, reason);
      current = await walletActionsRepo.update({
        id: current.id,
        providerActionId: input.providerActionId,
        status,
        providerStatus: input.providerStatus,
        amount: input.amount ?? current.amount,
        targetAmount: input.targetAmount ?? current.targetAmount,
        txHash: input.txHash ?? current.txHash,
        failureReason: status === MovementStatus.Failed
          ? input.failureReason ?? current.failureReason ?? 'provider_failed'
          : null,
        metadata: input.metadata,
        submittedAt:
          status === MovementStatus.Submitted || status === MovementStatus.Pending
            ? current.submittedAt ?? new Date()
            : current.submittedAt,
        confirmedAt: status === MovementStatus.Confirmed ? new Date() : current.confirmedAt,
      });
    }

    if (current.status === MovementStatus.Confirmed) {
      await this.appendSettlement(current);
    }
    return current;
  }

  private async appendSettlement(action: WalletAction): Promise<void> {
    if (await ledgerRepo.findByWalletActionId(action.id)) {
      return;
    }
    const amount = action.amount;
    if (!amount) {
      return;
    }
    const inbound = action.kind === WalletActionKind.FiatDeposit;
    try {
      await ledgerService.appendEvent({
        eventType: inbound ? LedgerEventType.FiatDeposit : LedgerEventType.FiatWithdrawal,
        asset: amount.asset,
        amount: formatMoney(amount),
        amountBase: amount.base,
        amountDecimals: amount.decimals,
        counterparty: PROVIDER,
        referenceId: action.providerActionId ?? action.id,
        accountId: action.accountId,
        userId: action.userId,
        walletActionId: action.id,
        txHash: action.txHash,
        status: 'completed',
        metadata: { kind: action.kind },
      });
    } catch (error) {
      if (await ledgerRepo.findByWalletActionId(action.id)) {
        return;
      }
      throw error;
    }
  }

  private async persistDepositAccount(input: {
    accountId: string;
    userId: string;
    walletId: string;
    remote: ProviderDepositAccount;
  }): Promise<FiatDepositAccount> {
    return fiatDepositAccountsRepo.upsert({
      accountId: input.accountId,
      userId: input.userId,
      walletId: input.walletId,
      provider: PROVIDER,
      providerRef: input.remote.ref.id,
      currency: input.remote.currency,
      rail: input.remote.rail,
      destinationAsset: input.remote.destinationAsset,
      destinationChain: input.remote.destinationChain,
      displaySummary: { ...input.remote.displaySummary },
      detailsEncrypted: input.remote.instructions ? encryptDetails(input.remote.instructions) : null,
      reusable: true,
      status:
        input.remote.status === 'activated' ? FiatAccountStatus.Active : FiatAccountStatus.Pending,
      metadata: {
        payment_rails: [...input.remote.paymentRails],
        environment: input.remote.environment,
      },
    });
  }

  private async requireMoneyContext(
    input: { userId: string; accountId: string },
    capability: MovementCapability,
  ): Promise<{
    wallet: NonNullable<Awaited<ReturnType<typeof walletsRepo.findPrimaryEvmByAccountId>>> & {
      externalWalletId: string;
    };
    subjectId: string;
    subjectKind: 'user' | 'organization';
  }> {
    assertProviderReady();
    await accountCapabilityService.assertProviderMovement({
      userId: input.userId,
      accountId: input.accountId,
      provider: PROVIDER,
      capability,
    });
    const wallet = await walletsRepo.findPrimaryEvmByAccountId(input.accountId);
    if (!wallet?.externalWalletId) {
      throw new FiatError(
        'wallet_missing',
        'A Privy embedded wallet must be provisioned before using fiat rails',
        409,
      );
    }
    const account = await accountService.requireAccount(input.accountId);
    const identity = await privyIdentitiesRepo.findByUserId(input.userId);
    if (!identity) {
      throw new FiatError('privy_identity_missing', 'Privy identity is not linked', 409);
    }
    if (account.type === AccountType.Personal) {
      return {
        wallet: { ...wallet, externalWalletId: wallet.externalWalletId },
        subjectId: identity.privyDid,
        subjectKind: 'user',
      };
    }
    const connection = await providerConnectionsRepo.find(
      input.accountId,
      PROVIDER,
      ProviderCapability.Kyc,
    );
    if (!connection?.externalRef) {
      throw new FiatError('organization_missing', 'Business KYB organization is not linked', 409);
    }
    return {
      wallet: { ...wallet, externalWalletId: wallet.externalWalletId },
      subjectId: connection.externalRef,
      subjectKind: 'organization',
    };
  }

  private async enqueuePayoutPoll(action: WalletAction): Promise<void> {
    if (!isQueueProcessingEnabled()) {
      return;
    }
    if (
      action.status === MovementStatus.Confirmed ||
      action.status === MovementStatus.Failed ||
      action.status === MovementStatus.Cancelled ||
      action.status === MovementStatus.Expired
    ) {
      return;
    }
    await publishEvent(
      QUEUE_NAMES.PRIVY_ACTION_POLL,
      { walletActionId: action.id, attempt: 1 },
      { delay: 8_000, jobId: `privy-action:${action.id}:1` },
    );
  }
}

export const fiatService = new FiatService();
