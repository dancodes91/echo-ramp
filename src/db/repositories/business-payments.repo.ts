/**
 * N3XT payment and escrow rows. Amounts stay integer base units.
 * Status updates do not rewrite amount_base.
 */
import type {
  BusinessPaymentDirection,
  BusinessPaymentKind,
  BusinessPaymentStatus,
  EscrowRole,
  EscrowStatus,
} from '../../adapters/contracts/business-payments.provider.js';
import { query } from '../client.js';

const PROVIDER = 'n3xt';

export interface BusinessPaymentRow {
  id: string;
  accountId: string;
  provider: string;
  providerPaymentId: string | null;
  kind: BusinessPaymentKind;
  direction: BusinessPaymentDirection;
  counterpartyBusinessRef: string | null;
  counterpartyName: string | null;
  senderWalletRef: string | null;
  amountBase: string;
  decimals: number;
  currency: string;
  status: BusinessPaymentStatus;
  providerStatus: string | null;
  idempotencyKey: string | null;
  description: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface EscrowAgreementRow {
  id: string;
  accountId: string;
  provider: string;
  role: EscrowRole;
  counterpartyBusinessRef: string;
  counterpartyName: string | null;
  tradeRef: string | null;
  milestoneRef: string | null;
  providerProgrammableId: string | null;
  providerContractId: string | null;
  providerDeliveryId: string | null;
  providerCancellationId: string | null;
  amountBase: string;
  decimals: number;
  currency: string;
  status: EscrowStatus;
  providerStatus: string | null;
  idempotencyKey: string | null;
  description: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentInsert {
  id: string;
  accountId: string;
  kind: BusinessPaymentKind;
  direction: BusinessPaymentDirection;
  counterpartyBusinessRef: string | null;
  counterpartyName: string | null;
  senderWalletRef: string | null;
  amountBase: string;
  description: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

interface EscrowInsert {
  id: string;
  accountId: string;
  role: EscrowRole;
  counterpartyBusinessRef: string;
  counterpartyName: string | null;
  tradeRef: string | null;
  milestoneRef: string | null;
  amountBase: string;
  description: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

interface OutcomePatch {
  status: string;
  providerStatus?: string | null;
  failureReason?: string | null;
  metadata?: Record<string, unknown>;
  providerPaymentId?: string | null;
  counterpartyBusinessRef?: string | null;
  counterpartyName?: string | null;
  senderWalletRef?: string | null;
  kind?: BusinessPaymentKind;
  direction?: BusinessPaymentDirection;
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function mapPayment(row: Record<string, unknown>): BusinessPaymentRow {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    provider: String(row.provider),
    providerPaymentId: row.provider_payment_id == null ? null : String(row.provider_payment_id),
    kind: row.kind as BusinessPaymentKind,
    direction: row.direction as BusinessPaymentDirection,
    counterpartyBusinessRef: row.counterparty_business_ref == null ? null : String(row.counterparty_business_ref),
    counterpartyName: row.counterparty_name == null ? null : String(row.counterparty_name),
    senderWalletRef: row.sender_wallet_ref == null ? null : String(row.sender_wallet_ref),
    amountBase: String(row.amount_base),
    decimals: Number(row.decimals),
    currency: String(row.currency),
    status: row.status as BusinessPaymentStatus,
    providerStatus: row.provider_status == null ? null : String(row.provider_status),
    idempotencyKey: row.idempotency_key == null ? null : String(row.idempotency_key),
    description: row.description == null ? null : String(row.description),
    failureReason: row.failure_reason == null ? null : String(row.failure_reason),
    metadata: asObject(row.metadata),
    createdAt: asDate(row.created_at as Date | string),
    updatedAt: asDate(row.updated_at as Date | string),
  };
}

function mapEscrow(row: Record<string, unknown>): EscrowAgreementRow {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    provider: String(row.provider),
    role: row.role as EscrowRole,
    counterpartyBusinessRef: String(row.counterparty_business_ref),
    counterpartyName: row.counterparty_name == null ? null : String(row.counterparty_name),
    tradeRef: row.trade_ref == null ? null : String(row.trade_ref),
    milestoneRef: row.milestone_ref == null ? null : String(row.milestone_ref),
    providerProgrammableId: row.provider_programmable_id == null ? null : String(row.provider_programmable_id),
    providerContractId: row.provider_contract_id == null ? null : String(row.provider_contract_id),
    providerDeliveryId: row.provider_delivery_id == null ? null : String(row.provider_delivery_id),
    providerCancellationId:
      row.provider_cancellation_id == null ? null : String(row.provider_cancellation_id),
    amountBase: String(row.amount_base),
    decimals: Number(row.decimals),
    currency: String(row.currency),
    status: row.status as EscrowStatus,
    providerStatus: row.provider_status == null ? null : String(row.provider_status),
    idempotencyKey: row.idempotency_key == null ? null : String(row.idempotency_key),
    description: row.description == null ? null : String(row.description),
    failureReason: row.failure_reason == null ? null : String(row.failure_reason),
    metadata: asObject(row.metadata),
    createdAt: asDate(row.created_at as Date | string),
    updatedAt: asDate(row.updated_at as Date | string),
  };
}

export class BusinessPaymentsRepository {
  async insert(input: PaymentInsert): Promise<BusinessPaymentRow | null> {
    const result = await query(
      `INSERT INTO business_payments (
         id, account_id, provider, kind, direction, counterparty_business_ref, counterparty_name,
         sender_wallet_ref, amount_base, decimals, currency, status, idempotency_key, description, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2, 'USD', 'created', $10, $11, $12::jsonb)
       ON CONFLICT (account_id, idempotency_key) WHERE idempotency_key IS NOT NULL
       DO NOTHING
       RETURNING *`,
      [
        input.id,
        input.accountId,
        PROVIDER,
        input.kind,
        input.direction,
        input.counterpartyBusinessRef,
        input.counterpartyName,
        input.senderWalletRef,
        input.amountBase,
        input.idempotencyKey,
        input.description,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return result.rowCount === 0 ? null : mapPayment(result.rows[0]);
  }

  async findById(id: string): Promise<BusinessPaymentRow | null> {
    const result = await query('SELECT * FROM business_payments WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapPayment(result.rows[0]);
  }

  async findByIdempotency(accountId: string, idempotencyKey: string): Promise<BusinessPaymentRow | null> {
    const result = await query(
      `SELECT * FROM business_payments WHERE account_id = $1 AND idempotency_key = $2`,
      [accountId, idempotencyKey],
    );
    return result.rowCount === 0 ? null : mapPayment(result.rows[0]);
  }

  async findByProviderPaymentId(accountId: string, providerPaymentId: string): Promise<BusinessPaymentRow | null> {
    const result = await query(
      `SELECT * FROM business_payments
       WHERE account_id = $1 AND provider = $2 AND provider_payment_id = $3`,
      [accountId, PROVIDER, providerPaymentId],
    );
    return result.rowCount === 0 ? null : mapPayment(result.rows[0]);
  }

  async compareAndSetStatus(
    id: string,
    from: BusinessPaymentStatus,
    to: BusinessPaymentStatus,
  ): Promise<BusinessPaymentRow | null> {
    const result = await query(
      `UPDATE business_payments
       SET status = $3, updated_at = NOW()
       WHERE id = $1 AND status = $2
       RETURNING *`,
      [id, from, to],
    );
    return result.rowCount === 0 ? null : mapPayment(result.rows[0]);
  }

  async saveOutcome(id: string, patch: OutcomePatch): Promise<BusinessPaymentRow> {
    const result = await query(
      `UPDATE business_payments
       SET status = $2,
           provider_status = COALESCE($3, provider_status),
           failure_reason = $4,
           provider_payment_id = COALESCE(provider_payment_id, $5),
           counterparty_business_ref = COALESCE($6, counterparty_business_ref),
           counterparty_name = COALESCE($7, counterparty_name),
           sender_wallet_ref = COALESCE($8, sender_wallet_ref),
           kind = COALESCE($9, kind),
           direction = COALESCE($10, direction),
           metadata = metadata || $11::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.status,
        patch.providerStatus ?? null,
        patch.failureReason ?? null,
        patch.providerPaymentId ?? null,
        patch.counterpartyBusinessRef ?? null,
        patch.counterpartyName ?? null,
        patch.senderWalletRef ?? null,
        patch.kind ?? null,
        patch.direction ?? null,
        JSON.stringify(patch.metadata ?? {}),
      ],
    );
    return mapPayment(result.rows[0]);
  }

  async listByAccount(accountId: string, limit: number): Promise<BusinessPaymentRow[]> {
    const result = await query(
      `SELECT * FROM business_payments
       WHERE account_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [accountId, limit],
    );
    return result.rows.map((row) => mapPayment(row));
  }

  async listResolvable(accountId: string): Promise<BusinessPaymentRow[]> {
    const result = await query(
      `SELECT * FROM business_payments
       WHERE account_id = $1
         AND status IN ('submitted', 'pending', 'unknown')
       ORDER BY created_at ASC`,
      [accountId],
    );
    return result.rows.map((row) => mapPayment(row));
  }

  async upsertObserved(input: {
    accountId: string;
    providerPaymentId: string;
    kind: BusinessPaymentKind;
    direction: BusinessPaymentDirection;
    counterpartyBusinessRef: string | null;
    counterpartyName: string | null;
    senderWalletRef: string | null;
    amountBase: string;
    status: BusinessPaymentStatus;
    providerStatus: string;
    description: string | null;
  }): Promise<BusinessPaymentRow> {
    const result = await query(
      `INSERT INTO business_payments (
         account_id, provider, provider_payment_id, kind, direction, counterparty_business_ref,
         counterparty_name, sender_wallet_ref, amount_base, decimals, currency, status,
         provider_status, description
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2, 'USD', $10, $11, $12)
       ON CONFLICT (account_id, provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL
       DO UPDATE SET
         status = EXCLUDED.status,
         provider_status = EXCLUDED.provider_status,
         kind = EXCLUDED.kind,
         direction = EXCLUDED.direction,
         counterparty_business_ref = COALESCE(business_payments.counterparty_business_ref, EXCLUDED.counterparty_business_ref),
         counterparty_name = COALESCE(business_payments.counterparty_name, EXCLUDED.counterparty_name),
         sender_wallet_ref = COALESCE(business_payments.sender_wallet_ref, EXCLUDED.sender_wallet_ref),
         description = COALESCE(business_payments.description, EXCLUDED.description),
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        PROVIDER,
        input.providerPaymentId,
        input.kind,
        input.direction,
        input.counterpartyBusinessRef,
        input.counterpartyName,
        input.senderWalletRef,
        input.amountBase,
        input.status,
        input.providerStatus,
        input.description,
      ],
    );
    return mapPayment(result.rows[0]);
  }
}

export class EscrowAgreementsRepository {
  async insert(input: EscrowInsert): Promise<EscrowAgreementRow | null> {
    const result = await query(
      `INSERT INTO escrow_agreements (
         id, account_id, provider, role, counterparty_business_ref, counterparty_name,
         trade_ref, milestone_ref, amount_base, decimals, currency, status,
         idempotency_key, description, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 2, 'USD', 'created', $10, $11, $12::jsonb)
       ON CONFLICT (account_id, idempotency_key) WHERE idempotency_key IS NOT NULL
       DO NOTHING
       RETURNING *`,
      [
        input.id,
        input.accountId,
        PROVIDER,
        input.role,
        input.counterpartyBusinessRef,
        input.counterpartyName,
        input.tradeRef,
        input.milestoneRef,
        input.amountBase,
        input.idempotencyKey,
        input.description,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return result.rowCount === 0 ? null : mapEscrow(result.rows[0]);
  }

  async findById(id: string): Promise<EscrowAgreementRow | null> {
    const result = await query('SELECT * FROM escrow_agreements WHERE id = $1', [id]);
    return result.rowCount === 0 ? null : mapEscrow(result.rows[0]);
  }

  async findByIdempotency(accountId: string, idempotencyKey: string): Promise<EscrowAgreementRow | null> {
    const result = await query(
      `SELECT * FROM escrow_agreements WHERE account_id = $1 AND idempotency_key = $2`,
      [accountId, idempotencyKey],
    );
    return result.rowCount === 0 ? null : mapEscrow(result.rows[0]);
  }

  async findByProviderId(accountId: string, providerProgrammableId: string): Promise<EscrowAgreementRow | null> {
    const result = await query(
      `SELECT * FROM escrow_agreements
       WHERE account_id = $1 AND provider = $2 AND provider_programmable_id = $3`,
      [accountId, PROVIDER, providerProgrammableId],
    );
    return result.rowCount === 0 ? null : mapEscrow(result.rows[0]);
  }

  async providerIds(accountId: string): Promise<string[]> {
    const result = await query(
      `SELECT provider_programmable_id FROM escrow_agreements
       WHERE account_id = $1 AND provider_programmable_id IS NOT NULL`,
      [accountId],
    );
    return result.rows.map((row) => String(row.provider_programmable_id));
  }

  async compareAndSetStatus(
    id: string,
    from: EscrowStatus,
    to: EscrowStatus,
  ): Promise<EscrowAgreementRow | null> {
    const result = await query(
      `UPDATE escrow_agreements
       SET status = $3, updated_at = NOW()
       WHERE id = $1 AND status = $2
       RETURNING *`,
      [id, from, to],
    );
    return result.rowCount === 0 ? null : mapEscrow(result.rows[0]);
  }

  async listByAccount(accountId: string): Promise<EscrowAgreementRow[]> {
    const result = await query(
      `SELECT * FROM escrow_agreements WHERE account_id = $1 ORDER BY created_at DESC`,
      [accountId],
    );
    return result.rows.map((row) => mapEscrow(row));
  }

  async listOpen(accountId: string): Promise<EscrowAgreementRow[]> {
    const result = await query(
      `SELECT * FROM escrow_agreements
       WHERE account_id = $1
         AND status IN ('created', 'submitted', 'pending_acceptance', 'locked', 'fulfillment_pending', 'cancellation_pending', 'unknown')
       ORDER BY created_at ASC`,
      [accountId],
    );
    return result.rows.map((row) => mapEscrow(row));
  }

  async save(id: string, patch: Partial<EscrowAgreementRow> & { metadata?: Record<string, unknown> }): Promise<EscrowAgreementRow> {
    const result = await query(
      `UPDATE escrow_agreements
       SET status = COALESCE($2, status),
           provider_status = COALESCE($3, provider_status),
           failure_reason = COALESCE($4, failure_reason),
           provider_programmable_id = COALESCE(provider_programmable_id, $5),
           provider_contract_id = COALESCE(provider_contract_id, $6),
           provider_delivery_id = COALESCE(provider_delivery_id, $7),
           provider_cancellation_id = COALESCE(provider_cancellation_id, $8),
           counterparty_name = COALESCE($9, counterparty_name),
           metadata = metadata || $10::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.status ?? null,
        patch.providerStatus ?? null,
        patch.failureReason ?? null,
        patch.providerProgrammableId ?? null,
        patch.providerContractId ?? null,
        patch.providerDeliveryId ?? null,
        patch.providerCancellationId ?? null,
        patch.counterpartyName ?? null,
        JSON.stringify(patch.metadata ?? {}),
      ],
    );
    return mapEscrow(result.rows[0]);
  }

  async upsertObserved(input: {
    accountId: string;
    role: EscrowRole;
    counterpartyBusinessRef: string;
    counterpartyName: string | null;
    providerProgrammableId: string;
    providerContractId: string | null;
    providerDeliveryId: string | null;
    providerCancellationId: string | null;
    amountBase: string;
    status: EscrowStatus;
    providerStatus: string;
    description: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<EscrowAgreementRow> {
    const result = await query(
      `INSERT INTO escrow_agreements (
         account_id, provider, role, counterparty_business_ref, counterparty_name,
         provider_programmable_id, provider_contract_id, provider_delivery_id, provider_cancellation_id,
         amount_base, decimals, currency, status, provider_status, description, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 2, 'USD', $11, $12, $13, $14::jsonb)
       ON CONFLICT (account_id, provider, provider_programmable_id) WHERE provider_programmable_id IS NOT NULL
       DO UPDATE SET
         status = EXCLUDED.status,
         provider_status = EXCLUDED.provider_status,
         provider_contract_id = COALESCE(EXCLUDED.provider_contract_id, escrow_agreements.provider_contract_id),
         provider_delivery_id = COALESCE(EXCLUDED.provider_delivery_id, escrow_agreements.provider_delivery_id),
         provider_cancellation_id = COALESCE(EXCLUDED.provider_cancellation_id, escrow_agreements.provider_cancellation_id),
         counterparty_name = COALESCE(escrow_agreements.counterparty_name, EXCLUDED.counterparty_name),
         description = COALESCE(escrow_agreements.description, EXCLUDED.description),
         metadata = escrow_agreements.metadata || (EXCLUDED.metadata - 'initiatedLocally'),
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        PROVIDER,
        input.role,
        input.counterpartyBusinessRef,
        input.counterpartyName,
        input.providerProgrammableId,
        input.providerContractId,
        input.providerDeliveryId,
        input.providerCancellationId,
        input.amountBase,
        input.status,
        input.providerStatus,
        input.description,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapEscrow(result.rows[0]);
  }
}

export const businessPaymentsRepo = new BusinessPaymentsRepository();
export const escrowAgreementsRepo = new EscrowAgreementsRepository();
