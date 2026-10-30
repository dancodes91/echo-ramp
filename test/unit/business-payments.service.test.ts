import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type {
  BusinessPayment,
  BusinessPaymentsProvider,
  ProviderEscrow,
} from '../../src/adapters/contracts/business-payments.provider.js';
import { N3xtApiError } from '../../src/adapters/n3xt/n3xt.client.js';
import type { BusinessPaymentRow, EscrowAgreementRow } from '../../src/db/repositories/business-payments.repo.js';
import { AppError } from '../../src/errors/app.error.js';
import {
  BusinessPaymentsService,
  type BusinessPaymentsDeps,
} from '../../src/services/business-payments.service.js';
import {
  AccountAccessRole,
  ProviderCapability,
  ProviderConnectionStatus,
  VerificationStatus,
  type ProviderConnection,
} from '../../src/types/index.js';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function paymentRow(partial: Partial<BusinessPaymentRow> & Pick<BusinessPaymentRow, 'id' | 'accountId'>): BusinessPaymentRow {
  return {
    provider: 'n3xt',
    providerPaymentId: null,
    kind: 'instant',
    direction: 'out',
    counterpartyBusinessRef: null,
    counterpartyName: null,
    senderWalletRef: null,
    amountBase: '100',
    decimals: 2,
    currency: 'USD',
    status: 'created',
    providerStatus: null,
    idempotencyKey: null,
    description: null,
    failureReason: null,
    metadata: {},
    createdAt: new Date('2026-10-22T00:00:00.000Z'),
    updatedAt: new Date('2026-10-22T00:00:00.000Z'),
    ...partial,
  };
}

function remotePayment(partial: Partial<BusinessPayment> = {}): BusinessPayment {
  return {
    providerPaymentId: 'pay-1',
    kind: 'instant',
    direction: 'out',
    counterpartyBusinessRef: 'biz-b',
    counterpartyName: 'Rheza B',
    senderWalletRef: 'wallet-1',
    amountCents: '100',
    currency: 'USD',
    status: 'completed',
    providerStatus: 'completed',
    description: null,
    createdAt: '2026-10-22T00:00:00.000Z',
    updatedAt: '2026-10-22T00:00:00.000Z',
    ...partial,
  };
}

function harness() {
  const payments: BusinessPaymentRow[] = [];
  const escrows: EscrowAgreementRow[] = [];
  const connections: ProviderConnection[] = [];
  const roles: AccountAccessRole[] = [];
  const sends: string[] = [];
  const phases: string[] = [];
  let moneyOn = true;
  let denied = false;
  let forceUnique = false;
  let availableCents = '100000';
  let alias = 'rheza_a';
  let found: BusinessPayment | null = null;
  let failSend: 'none' | 'unknown' | 'rejected' | 'unsent' = 'none';
  let remoteEscrow: ProviderEscrow | null = null;
  let fulfils = 0;

  const provider: BusinessPaymentsProvider = {
    provider: 'n3xt',
    async whoami() {
      return alias === 'rheza_b'
        ? { userRef: 'user-b', businessRef: 'biz-b', businessName: 'Rheza B' }
        : { userRef: 'user-a', businessRef: 'biz-a', businessName: 'Rheza A' };
    },
    async listWallets() {
      return [
        {
          ref: 'wallet-1',
          nickname: 'Default Wallet',
          currency: 'USD',
          availableCents,
          status: 'active',
        },
      ];
    },
    async listPayments() {
      return [];
    },
    async getPayment(id) {
      return found && found.providerPaymentId === id ? found : null;
    },
    async findPaymentByRef(id, amountCents) {
      return found && found.amountCents === amountCents && (found.description ?? '').includes(id) ? found : null;
    },
    async sendInstantPayment(input) {
      sends.push(input.description);
      if (failSend === 'unknown') {
        throw new Error('socket hang up');
      }
      if (failSend === 'rejected') {
        throw new N3xtApiError('insufficient balance', 'rejected', true, 422);
      }
      if (failSend === 'unsent') {
        throw new N3xtApiError('N3XT token request did not answer', 'rejected', false, 502);
      }
      return { providerPaymentId: 'pay-1' };
    },
    async createEscrow(input) {
      remoteEscrow = {
        providerProgrammableId: 'mf-1',
        providerProgrammableRef: null,
        providerContractId: 'contract-1',
        providerDeliveryId: null,
        providerCancellationId: null,
        role: input.initiator,
        payerInitiated: input.initiator === 'payer',
        counterpartyBusinessRef: input.counterpartyBusinessRef,
        counterpartyName: 'Rheza B',
        senderWalletRef: input.walletRef,
        amountCents: input.amountCents,
        feeCents: '50',
        status: 'pending_acceptance',
        providerStatus: 'contract_pending',
        description: input.description,
        createdAt: '2026-10-22T00:00:00.000Z',
        updatedAt: '2026-10-22T00:00:00.000Z',
      };
      return { providerProgrammableId: 'mf-1' };
    },
    async respondToEscrow(input) {
      if (!remoteEscrow) {
        throw new Error('missing escrow');
      }
      remoteEscrow = {
        ...remoteEscrow,
        status: input.decision === 'accepted' ? 'locked' : 'cancelled',
        providerStatus: input.decision === 'accepted' ? 'lockbox' : 'not_contracted',
      };
    },
    async fulfilEscrow(input) {
      fulfils += 1;
      if (!remoteEscrow) {
        throw new Error('missing escrow');
      }
      remoteEscrow =
        input.as === 'recipient'
          ? {
              ...remoteEscrow,
              status: 'fulfillment_pending',
              providerStatus: 'lockbox',
              providerDeliveryId: 'del-1',
            }
          : { ...remoteEscrow, status: 'completed', providerStatus: 'programmable_complete' };
    },
    async cancelEscrow(input) {
      phases.push(input.phase);
      if (!remoteEscrow) {
        throw new Error('missing escrow');
      }
      if (input.phase === 'contract') {
        remoteEscrow = { ...remoteEscrow, status: 'cancelled', providerStatus: 'not_contracted' };
      }
    },
    async getEscrow() {
      return remoteEscrow;
    },
    async listEscrows() {
      return [];
    },
  };

  const deps: BusinessPaymentsDeps = {
    connections: {
      async find(accountId) {
        return connections.find((row) => row.accountId === accountId && row.status === ProviderConnectionStatus.Active) ?? null;
      },
      async findActiveByExternalRef(_provider, _capability, externalRef) {
        return connections.find((row) => row.externalRef === externalRef && row.status === ProviderConnectionStatus.Active) ?? null;
      },
      async listActive() {
        return connections.filter((row) => row.status === ProviderConnectionStatus.Active);
      },
      async upsert(input) {
        if (forceUnique) {
          const error = new Error('duplicate') as Error & { code: string };
          error.code = '23505';
          throw error;
        }
        const existing = connections.find((row) => row.accountId === input.accountId);
        const next: ProviderConnection = {
          id: existing?.id ?? `conn-${input.accountId}`,
          accountId: input.accountId,
          provider: input.provider,
          capability: ProviderCapability.BusinessPayments,
          externalRef: input.externalRef ?? existing?.externalRef ?? null,
          status: input.status,
          verificationStatus: input.verificationStatus,
          providerStatus: input.providerStatus ?? null,
          feeBand: null,
          failureReason: input.failureReason ?? null,
          metadata: input.metadata ?? {},
          connectedAt: input.connectedAt ?? existing?.connectedAt ?? null,
          createdAt: existing?.createdAt ?? new Date(),
          updatedAt: new Date(),
        };
        if (existing) {
          Object.assign(existing, next);
          return existing;
        }
        connections.push(next);
        return next;
      },
    },
    payments: {
      async insert(input) {
        if (payments.some((row) => row.accountId === input.accountId && row.idempotencyKey === input.idempotencyKey)) {
          return null;
        }
        const row = paymentRow({
          id: input.id,
          accountId: input.accountId,
          kind: input.kind,
          direction: input.direction,
          counterpartyBusinessRef: input.counterpartyBusinessRef,
          counterpartyName: input.counterpartyName,
          senderWalletRef: input.senderWalletRef,
          amountBase: input.amountBase,
          idempotencyKey: input.idempotencyKey,
          description: input.description,
          metadata: input.metadata ?? {},
        });
        payments.push(row);
        return row;
      },
      async findById(id) {
        return payments.find((row) => row.id === id) ?? null;
      },
      async findByIdempotency(accountId, key) {
        return payments.find((row) => row.accountId === accountId && row.idempotencyKey === key) ?? null;
      },
      async findByProviderPaymentId(accountId, providerPaymentId) {
        return payments.find((row) => row.accountId === accountId && row.providerPaymentId === providerPaymentId) ?? null;
      },
      async compareAndSetStatus(id, from, to) {
        const row = payments.find((item) => item.id === id && item.status === from);
        if (!row) {
          return null;
        }
        row.status = to;
        return row;
      },
      async saveOutcome(id, patch) {
        const row = payments.find((item) => item.id === id);
        if (!row) {
          throw new Error('missing payment');
        }
        row.status = patch.status;
        row.providerStatus = patch.providerStatus ?? row.providerStatus;
        row.failureReason = patch.failureReason ?? null;
        row.providerPaymentId = row.providerPaymentId ?? patch.providerPaymentId ?? null;
        row.counterpartyBusinessRef = patch.counterpartyBusinessRef ?? row.counterpartyBusinessRef;
        row.counterpartyName = patch.counterpartyName ?? row.counterpartyName;
        row.senderWalletRef = patch.senderWalletRef ?? row.senderWalletRef;
        row.kind = patch.kind ?? row.kind;
        row.direction = patch.direction ?? row.direction;
        row.metadata = { ...row.metadata, ...(patch.metadata ?? {}) };
        return row;
      },
      async listByAccount(accountId) {
        return payments.filter((row) => row.accountId === accountId);
      },
      async listResolvable(accountId) {
        return payments.filter(
          (row) => row.accountId === accountId && ['submitted', 'pending', 'unknown'].includes(row.status),
        );
      },
      async upsertObserved(input) {
        const existing = payments.find(
          (row) => row.accountId === input.accountId && row.providerPaymentId === input.providerPaymentId,
        );
        if (existing) {
          existing.status = input.status;
          existing.providerStatus = input.providerStatus;
          return existing;
        }
        const row = paymentRow({
          id: `obs-${input.providerPaymentId}`,
          accountId: input.accountId,
          providerPaymentId: input.providerPaymentId,
          kind: input.kind,
          direction: input.direction,
          counterpartyBusinessRef: input.counterpartyBusinessRef,
          counterpartyName: input.counterpartyName,
          senderWalletRef: input.senderWalletRef,
          amountBase: input.amountBase,
          status: input.status,
          providerStatus: input.providerStatus,
          description: input.description,
        });
        payments.push(row);
        return row;
      },
    },
    escrows: {
      async insert(input) {
        if (escrows.some((row) => row.accountId === input.accountId && row.idempotencyKey === input.idempotencyKey)) {
          return null;
        }
        const row: EscrowAgreementRow = {
          id: input.id,
          accountId: input.accountId,
          provider: 'n3xt',
          role: input.role,
          counterpartyBusinessRef: input.counterpartyBusinessRef,
          counterpartyName: input.counterpartyName,
          tradeRef: input.tradeRef,
          milestoneRef: input.milestoneRef,
          providerProgrammableId: null,
          providerContractId: null,
          providerDeliveryId: null,
          providerCancellationId: null,
          amountBase: input.amountBase,
          decimals: 2,
          currency: 'USD',
          status: 'created',
          providerStatus: null,
          idempotencyKey: input.idempotencyKey,
          description: input.description,
          failureReason: null,
          metadata: input.metadata ?? {},
          createdAt: new Date('2026-10-22T00:00:00.000Z'),
          updatedAt: new Date('2026-10-22T00:00:00.000Z'),
        };
        escrows.push(row);
        return row;
      },
      async findById(id) {
        return escrows.find((row) => row.id === id) ?? null;
      },
      async findByIdempotency(accountId, key) {
        return escrows.find((row) => row.accountId === accountId && row.idempotencyKey === key) ?? null;
      },
      async findByProviderId(accountId, providerProgrammableId) {
        return escrows.find((row) => row.accountId === accountId && row.providerProgrammableId === providerProgrammableId) ?? null;
      },
      async compareAndSetStatus(id, from, to) {
        const row = escrows.find((item) => item.id === id && item.status === from);
        if (!row) {
          return null;
        }
        row.status = to;
        return row;
      },
      async listByAccount(accountId) {
        return escrows.filter((row) => row.accountId === accountId);
      },
      async listOpen(accountId) {
        return escrows.filter((row) => row.accountId === accountId && row.status !== 'completed' && row.status !== 'cancelled' && row.status !== 'failed');
      },
      async save(id, patch) {
        const row = escrows.find((item) => item.id === id);
        if (!row) {
          throw new Error('missing escrow');
        }
        if (patch.status) {
          row.status = patch.status;
        }
        if (patch.providerStatus) {
          row.providerStatus = patch.providerStatus;
        }
        if (patch.failureReason) {
          row.failureReason = patch.failureReason;
        }
        row.providerProgrammableId = row.providerProgrammableId ?? patch.providerProgrammableId ?? null;
        row.providerContractId = row.providerContractId ?? patch.providerContractId ?? null;
        row.providerDeliveryId = row.providerDeliveryId ?? patch.providerDeliveryId ?? null;
        row.providerCancellationId = row.providerCancellationId ?? patch.providerCancellationId ?? null;
        row.counterpartyName = patch.counterpartyName ?? row.counterpartyName;
        row.metadata = { ...row.metadata, ...(patch.metadata ?? {}) };
        return row;
      },
      async upsertObserved(input) {
        const row: EscrowAgreementRow = {
          id: `escrow-${input.providerProgrammableId}`,
          accountId: input.accountId,
          provider: 'n3xt',
          role: input.role,
          counterpartyBusinessRef: input.counterpartyBusinessRef,
          counterpartyName: input.counterpartyName,
          tradeRef: null,
          milestoneRef: null,
          providerProgrammableId: input.providerProgrammableId,
          providerContractId: input.providerContractId,
          providerDeliveryId: input.providerDeliveryId,
          providerCancellationId: input.providerCancellationId,
          amountBase: input.amountBase,
          decimals: 2,
          currency: 'USD',
          status: input.status,
          providerStatus: input.providerStatus,
          idempotencyKey: null,
          description: input.description,
          failureReason: null,
          metadata: input.metadata ?? {},
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        escrows.push(row);
        return row;
      },
    },
    accounts: {
      async findById(id) {
        if (id !== A && id !== B) {
          return null;
        }
        return {
          id,
          integratorId: 'integrator',
          type: 'business',
          displayName: id === A ? 'Rheza A' : 'Rheza B',
          status: 'approved',
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never;
      },
    },
    providerFor(next) {
      alias = next;
      return provider;
    },
    audit: { async record() { return null; } },
    async requireAccess(_userId, _accountId, role) {
      roles.push(role);
      if (denied) {
        throw new AppError('account_access_denied', 'No access to this account', 403);
      }
    },
    moneyMovementEnabled: () => moneyOn,
    environment: () => 'beta',
    now: () => 1_700_000_000_000,
  };

  return {
    service: new BusinessPaymentsService(deps),
    payments,
    escrows,
    roles,
    sends,
    phases,
    set moneyOn(value: boolean) {
      moneyOn = value;
    },
    set denied(value: boolean) {
      denied = value;
    },
    set forceUnique(value: boolean) {
      forceUnique = value;
    },
    set availableCents(value: string) {
      availableCents = value;
    },
    set found(value: BusinessPayment | null) {
      found = value;
    },
    set failSend(value: 'none' | 'unknown' | 'rejected' | 'unsent') {
      failSend = value;
    },
    set remoteEscrow(value: ProviderEscrow | null) {
      remoteEscrow = value;
    },
    get remoteEscrow() {
      return remoteEscrow;
    },
    get fulfils() {
      return fulfils;
    },
  };
}

async function linkPair(box: ReturnType<typeof harness>) {
  await box.service.linkAccount({ accountId: A, credentialAlias: 'rheza_a', actorId: 'admin-api-key' });
  await box.service.linkAccount({ accountId: B, credentialAlias: 'rheza_b', actorId: 'admin-api-key' });
}

function pay(box: ReturnType<typeof harness>, idempotencyKey = 'key-1') {
  return box.service.sendInstantPayment({
    userId: 'user-1',
    accountId: A,
    idempotencyKey,
    recipientAccountId: B,
    amount: '1.00',
    description: 'Invoice',
  });
}

describe('business payments migration', () => {
  it('keeps one live N3XT business on one Rheza account', () => {
    const sql = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations/031_business_payments.sql'),
      'utf8',
    );
    expect(sql).toContain('CREATE TABLE business_payments');
    expect(sql).toContain('CREATE TABLE escrow_agreements');
    expect(sql).toContain('uq_provider_connections_n3xt_business');
    expect(sql).toContain("provider = 'n3xt'");
    expect(sql).not.toContain('CHECK (kind IN');
  });
});

describe('BusinessPaymentsService', () => {
  it('refuses a payment when money movement is off and does not call N3XT', async () => {
    const box = harness();
    box.moneyOn = false;
    await expect(pay(box)).rejects.toMatchObject({ code: 'money_movement_disabled' });
    expect(box.sends).toHaveLength(0);
  });

  it('refuses a counterparty that is not a linked Rheza account', async () => {
    const box = harness();
    await box.service.linkAccount({ accountId: A, credentialAlias: 'rheza_a', actorId: 'admin-api-key' });
    await expect(pay(box)).rejects.toMatchObject({ code: 'counterparty_not_linked' });
    expect(box.sends).toHaveLength(0);
  });

  it('checks viewer access for a read and admin access for a payment', async () => {
    const box = harness();
    await box.service.listWallets('user-1', A);
    expect(box.roles).toEqual([AccountAccessRole.Viewer]);
    box.denied = true;
    await expect(box.service.listWallets('user-1', A)).rejects.toMatchObject({ code: 'account_access_denied' });
    box.denied = false;
    await linkPair(box);
    await pay(box);
    expect(box.roles).toContain(AccountAccessRole.Admin);
  });

  it('rejects a second link for the same N3XT business', async () => {
    const box = harness();
    await box.service.linkAccount({ accountId: A, credentialAlias: 'rheza_a', actorId: 'admin-api-key' });
    await expect(
      box.service.linkAccount({ accountId: B, credentialAlias: 'rheza_a', actorId: 'admin-api-key' }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('maps a unique-index violation while linking to a conflict', async () => {
    const box = harness();
    box.forceUnique = true;
    await expect(
      box.service.linkAccount({ accountId: A, credentialAlias: 'rheza_a', actorId: 'admin-api-key' }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('does not send an unknown payment again and lets the sweep attach it', async () => {
    const box = harness();
    await linkPair(box);
    box.failSend = 'unknown';
    const first = await pay(box);
    expect(first.uncertain).toBe(true);
    expect(first.record.status).toBe('unknown');
    expect(box.sends).toHaveLength(1);
    const replay = await pay(box);
    expect(replay.replay).toBe(true);
    expect(box.sends).toHaveLength(1);

    box.found = remotePayment({
      description: first.record.description,
      amountCents: '100',
    });
    await box.service.syncAccount(A, { force: true });
    expect(box.payments[0]?.status).toBe('completed');
    expect(box.payments[0]?.providerPaymentId).toBe('pay-1');
    expect(box.sends).toHaveLength(1);
    expect(box.payments[0]?.amountBase).toBe('100');
  });

  it('lets the same key try again only when the payment was never sent', async () => {
    const box = harness();
    await linkPair(box);
    box.failSend = 'unsent';
    await expect(pay(box)).rejects.toMatchObject({ code: 'n3xt_unavailable' });
    expect(box.payments[0]?.status).toBe('created');
    box.failSend = 'none';
    box.found = remotePayment();
    const sent = await pay(box);
    expect(sent.record.status).toBe('completed');
    expect(box.sends).toHaveLength(2);
  });

  it('moves a refused payment to failed and does not send it again', async () => {
    const box = harness();
    await linkPair(box);
    box.failSend = 'rejected';
    await expect(pay(box)).rejects.toMatchObject({ code: 'n3xt_rejected' });
    expect(box.payments[0]?.status).toBe('failed');
    const replay = await pay(box);
    expect(replay.replay).toBe(true);
    expect(replay.record.status).toBe('failed');
    expect(box.sends).toHaveLength(1);
  });

  it('runs an escrow from create through cancel, accept, delivery and release', async () => {
    const box = harness();
    await linkPair(box);
    const created = await box.service.createEscrow({
      userId: 'user-1',
      accountId: A,
      idempotencyKey: 'escrow-1',
      recipientAccountId: B,
      initiator: 'payer',
      amount: '200.00',
      description: 'Milestone',
      tradeRef: 'trade-1',
      milestoneRef: 'mile-1',
    });
    expect(created.record.status).toBe('pending_acceptance');
    expect(created.record.metadata.feeCents).toBe('50');

    const cancelled = await box.service.escrowAction({
      userId: 'user-1',
      accountId: A,
      escrowId: created.record.id,
      action: 'cancel',
    });
    expect(box.phases).toEqual(['contract']);
    expect(cancelled.status).toBe('cancelled');

    box.remoteEscrow = {
      ...(box.remoteEscrow as ProviderEscrow),
      status: 'pending_acceptance',
      providerStatus: 'contract_pending',
    };
    box.escrows.push({
      ...created.record,
      id: 'escrow-b',
      accountId: B,
      role: 'recipient',
      status: 'pending_acceptance',
      metadata: { initiatedLocally: false, payerInitiated: true },
      providerProgrammableId: 'mf-1',
      providerContractId: 'contract-1',
    });
    const accepted = await box.service.escrowAction({
      userId: 'user-2',
      accountId: B,
      escrowId: 'escrow-b',
      action: 'accept',
    });
    expect(accepted.status).toBe('locked');

    const delivered = await box.service.escrowAction({
      userId: 'user-2',
      accountId: B,
      escrowId: 'escrow-b',
      action: 'fulfil',
    });
    expect(delivered.status).toBe('fulfillment_pending');

    const payer = box.escrows.find((row) => row.id === created.record.id);
    if (!payer || !box.remoteEscrow) {
      throw new Error('escrow fixture missing');
    }
    payer.status = 'fulfillment_pending';
    payer.providerDeliveryId = 'del-1';
    box.remoteEscrow = { ...box.remoteEscrow, role: 'payer', providerDeliveryId: 'del-1' };
    const released = await box.service.escrowAction({
      userId: 'user-1',
      accountId: A,
      escrowId: payer.id,
      action: 'fulfil',
    });
    expect(released.status).toBe('completed');
    expect(box.fulfils).toBe(2);
  });

  it('does not release locked funds before the other business confirms delivery', async () => {
    const box = harness();
    await linkPair(box);
    box.remoteEscrow = {
      providerProgrammableId: 'mf-2',
      providerProgrammableRef: null,
      providerContractId: 'contract-2',
      providerDeliveryId: null,
      providerCancellationId: null,
      role: 'payer',
      payerInitiated: true,
      counterpartyBusinessRef: 'biz-b',
      counterpartyName: 'Rheza B',
      senderWalletRef: 'wallet-1',
      amountCents: '100',
      feeCents: null,
      status: 'locked',
      providerStatus: 'lockbox',
      description: null,
      createdAt: '2026-10-22T00:00:00.000Z',
      updatedAt: '2026-10-22T00:00:00.000Z',
    };
    box.escrows.push({
      id: 'locked',
      accountId: A,
      provider: 'n3xt',
      role: 'payer',
      counterpartyBusinessRef: 'biz-b',
      counterpartyName: 'Rheza B',
      tradeRef: null,
      milestoneRef: null,
      providerProgrammableId: 'mf-2',
      providerContractId: 'contract-2',
      providerDeliveryId: null,
      providerCancellationId: null,
      amountBase: '100',
      decimals: 2,
      currency: 'USD',
      status: 'locked',
      providerStatus: 'lockbox',
      idempotencyKey: null,
      description: null,
      failureReason: null,
      metadata: { initiatedLocally: true },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await expect(
      box.service.escrowAction({ userId: 'user-1', accountId: A, escrowId: 'locked', action: 'fulfil' }),
    ).rejects.toThrow(/confirms delivery/);
    expect(box.fulfils).toBe(0);
  });
});
