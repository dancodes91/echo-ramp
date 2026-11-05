/**
 * N3XT payloads to Rheza amounts and statuses.
 *
 * The status tables are the ones written down in docs/N3XT.md. A value that
 * is not in that table stays `unknown`; the raw string is kept on the record.
 */
import { z } from 'zod';

import { AdapterError } from '../adapter.types.js';
import type {
  BusinessPayment,
  BusinessPaymentDirection,
  BusinessPaymentKind,
  BusinessPaymentStatus,
  BusinessProfile,
  BusinessWallet,
  EscrowRole,
  EscrowStatus,
  ProviderEscrow,
} from '../contracts/business-payments.provider.js';
import { formatMoney, moneyFromBaseUnits, moneyFromDecimalString } from '../../domain/money.js';
import { MoneyError } from '../../errors/money.error.js';

const USD = 'USD';
const USD_DECIMALS = 2;

/** Embedded in N3XT descriptions. N3XT has no idempotency key of its own. */
export const RHEZA_REF_PREFIX = 'Rheza ref ';

export function rhezaRef(internalId: string): string {
  return `${RHEZA_REF_PREFIX}${internalId}`;
}

export function descriptionHasRhezaRef(description: string | null | undefined, internalId: string): boolean {
  return typeof description === 'string' && description.includes(rhezaRef(internalId));
}

/**
 * Integer cents from a USD decimal string.
 * Rejects exponents, a leading sign other than a minus the money parser
 * already rejects for payments, more than two decimal places, and whitespace.
 */
export function usdToCents(value: string): string {
  if (typeof value !== 'string' || value !== value.trim() || value.startsWith('+') || value.includes(' ')) {
    throw new MoneyError('money_invalid_amount', 'Amount must be a plain USD decimal string', {
      asset: USD,
    });
  }
  const parsed = moneyFromDecimalString(value, USD_DECIMALS, USD);
  if (parsed.base < 0n) {
    throw new MoneyError('money_invalid_amount', 'Amount must not be negative', { asset: USD });
  }
  return parsed.base.toString();
}

export function centsToUsd(cents: string): string {
  return formatMoney(moneyFromBaseUnits(cents, USD_DECIMALS, USD));
}

function decimalFromJsonNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new MoneyError('money_invalid_amount', 'Amount must be a finite decimal', { asset: USD });
  }
  const text = Object.is(value, -0) ? '0' : value.toString();
  if (/e/i.test(text)) {
    throw new MoneyError('money_invalid_amount', 'Amount must not use an exponent', { asset: USD });
  }
  return text;
}

export function parseUsdField(value: string | number): string {
  return usdToCents(typeof value === 'number' ? decimalFromJsonNumber(value) : value);
}

const amountField = z.union([z.string(), z.number()]);

const PAYMENT_STATUS: Record<string, BusinessPaymentStatus> = {
  queued: 'pending',
  requested: 'pending',
  initiated: 'pending',
  lockbox: 'pending',
  released: 'completed',
  completed: 'completed',
  confirmed: 'completed',
  transferred: 'completed',
  minted: 'completed',
  burned: 'completed',
  cancelled: 'cancelled',
  declined: 'cancelled',
  failed: 'failed',
  reverted: 'failed',
};

const ESCROW_STATUS: Record<string, EscrowStatus> = {
  contract_pending: 'pending_acceptance',
  queued: 'pending_acceptance',
  requested: 'pending_acceptance',
  initiated: 'pending_acceptance',
  lockbox: 'locked',
  programmable_complete: 'completed',
  released: 'completed',
  completed: 'completed',
  confirmed: 'completed',
  not_contracted: 'cancelled',
  cancelled: 'cancelled',
  declined: 'cancelled',
  failed: 'failed',
  reverted: 'failed',
};

export function mapPaymentStatus(providerStatus: string): BusinessPaymentStatus {
  return PAYMENT_STATUS[providerStatus] ?? 'unknown';
}

export function mapProgrammableStatus(providerStatus: string): EscrowStatus {
  return ESCROW_STATUS[providerStatus] ?? 'unknown';
}

export function escrowStatusFromRecord(input: {
  providerStatus: string;
  deliveryId: string | null;
  cancellationId: string | null;
}): EscrowStatus {
  const mapped = mapProgrammableStatus(input.providerStatus);
  if (mapped === 'completed' || mapped === 'cancelled' || mapped === 'failed') {
    return mapped;
  }
  if (mapped === 'locked' && input.cancellationId) {
    return 'cancellation_pending';
  }
  if (mapped === 'locked' && input.deliveryId) {
    return 'fulfillment_pending';
  }
  return mapped;
}

const paymentSchema = z
  .object({
    id: z.string().min(1),
    sender: z.string().nullable().optional(),
    senderBusinessId: z.string().nullable().optional(),
    senderBusinessName: z.string().nullable().optional(),
    recipientBusinessId: z.string().nullable().optional(),
    recipientBusinessName: z.string().nullable().optional(),
    amount: amountField,
    status: z.string(),
    description: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

const programmableSchema = z
  .object({
    id: z.string().min(1),
    programmableId: z.string().nullable().optional(),
    contractId: z.string().nullable().optional(),
    cancellationId: z.string().nullable().optional(),
    deliveryId: z.string().nullable().optional(),
    payerInitiated: z.boolean(),
    senderWalletId: z.string().nullable().optional(),
    amount: amountField,
    status: z.string(),
    description: z.string().nullable().optional(),
    feeAmount: amountField.nullable().optional(),
    counterPartyBusinessId: z.string().nullable().optional(),
    counterPartyBusinessName: z.string().nullable().optional(),
    authorBusinessId: z.string().nullable().optional(),
    authorBusinessName: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

const walletSchema = z
  .object({
    id: z.string().min(1),
    nickname: z.string().nullable().optional(),
    balance: z.union([z.string(), z.number()]),
    status: z.string().nullable().optional(),
    isPublicWallet: z.boolean(),
    isRegulatory: z.boolean().optional(),
    isContactsOnly: z.boolean().optional(),
  })
  .passthrough();

const userSchema = z
  .object({
    id: z.string().min(1),
    businessId: z.string().min(1),
    businessName: z.string().min(1),
  })
  .passthrough();

const createdSchema = z.object({ id: z.string().min(1) }).passthrough();

export const n3xtUserSchema = userSchema;
export const n3xtCreatedSchema = createdSchema;
export const n3xtWalletListSchema = z.array(walletSchema);
export const n3xtPaymentListSchema = z.union([
  z.array(paymentSchema),
  z.object({ payments: z.array(paymentSchema) }).passthrough(),
]);
export const n3xtPaymentSchema = paymentSchema;

const programmableRow = z.union([
  programmableSchema,
  z.object({ programmable: programmableSchema }).passthrough(),
]);

export const n3xtProgrammableSchema = programmableRow;
export const n3xtProgrammableListSchema = z.array(programmableRow);

type PaymentJson = z.infer<typeof paymentSchema>;
type ProgrammableJson = z.infer<typeof programmableSchema>;

function unwrapProgrammable(value: z.infer<typeof programmableRow>): ProgrammableJson {
  const record = value as { programmable?: ProgrammableJson };
  if (record.programmable && typeof record.programmable === 'object' && 'id' in record.programmable) {
    return record.programmable;
  }
  return value as ProgrammableJson;
}

function nullable(value: string | null | undefined): string | null {
  return value && value.length > 0 ? value : null;
}

export function classifyPayment(
  payment: PaymentJson,
  ourBusinessRef: string,
): { kind: BusinessPaymentKind; direction: BusinessPaymentDirection; counterpartyRef: string | null; counterpartyName: string | null } {
  const senderRef = nullable(payment.senderBusinessId);
  const recipientRef = nullable(payment.recipientBusinessId);
  const description = payment.description ?? '';
  const senderName = payment.senderBusinessName ?? '';
  const recipientName = payment.recipientBusinessName ?? '';

  let direction: BusinessPaymentDirection;
  if (senderRef && recipientRef && senderRef === recipientRef) {
    direction = 'internal';
  } else if (senderRef === ourBusinessRef) {
    direction = 'out';
  } else if (recipientRef === ourBusinessRef) {
    direction = 'in';
  } else {
    direction = 'out';
  }

  const counterpartyRef = direction === 'out' ? recipientRef : direction === 'in' ? senderRef : senderRef;
  const counterpartyName =
    direction === 'out'
      ? nullable(payment.recipientBusinessName)
      : direction === 'in'
        ? nullable(payment.senderBusinessName)
        : nullable(payment.recipientBusinessName);

  let kind: BusinessPaymentKind = 'instant';
  if (/^programmable fee of\b/i.test(description.trim())) {
    kind = 'fee';
  } else if (
    description.trim().toLowerCase() === 'deposit' &&
    (senderName === 'N3XT System' || recipientName === 'N3XT System')
  ) {
    kind = 'deposit';
  } else if (direction === 'internal') {
    kind = 'internal';
  }

  return { kind, direction, counterpartyRef, counterpartyName };
}

export function toBusinessPayment(payment: PaymentJson, ourBusinessRef: string): BusinessPayment {
  const classified = classifyPayment(payment, ourBusinessRef);
  return {
    providerPaymentId: payment.id,
    kind: classified.kind,
    direction: classified.direction,
    counterpartyBusinessRef: classified.counterpartyRef,
    counterpartyName: classified.counterpartyName,
    senderWalletRef: nullable(payment.sender),
    amountCents: parseUsdField(payment.amount),
    currency: 'USD',
    status: mapPaymentStatus(payment.status),
    providerStatus: payment.status,
    description: nullable(payment.description),
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

export function toProviderEscrow(value: z.infer<typeof programmableRow>, ourBusinessRef: string): ProviderEscrow {
  const record = unwrapProgrammable(value);
  const authorRef = nullable(record.authorBusinessId);
  const counterpartyOnRecord = nullable(record.counterPartyBusinessId);
  if (!authorRef || !counterpartyOnRecord) {
    throw new AdapterError(
      'Programmable payment is missing a business id',
      'n3xt',
      'n3xt_invalid_response',
      502,
    );
  }
  const weAreAuthor = authorRef === ourBusinessRef;
  const role: EscrowRole = weAreAuthor
    ? record.payerInitiated
      ? 'payer'
      : 'recipient'
    : record.payerInitiated
      ? 'recipient'
      : 'payer';
  const counterpartyBusinessRef = weAreAuthor ? counterpartyOnRecord : authorRef;
  const counterpartyName = weAreAuthor
    ? nullable(record.counterPartyBusinessName)
    : nullable(record.authorBusinessName);
  const deliveryId = nullable(record.deliveryId);
  const cancellationId = nullable(record.cancellationId);
  return {
    providerProgrammableId: record.id,
    providerProgrammableRef: nullable(record.programmableId),
    providerContractId: nullable(record.contractId),
    providerDeliveryId: deliveryId,
    providerCancellationId: cancellationId,
    role,
    payerInitiated: record.payerInitiated,
    counterpartyBusinessRef,
    counterpartyName,
    senderWalletRef: nullable(record.senderWalletId),
    amountCents: parseUsdField(record.amount),
    feeCents: record.feeAmount == null ? null : parseUsdField(record.feeAmount),
    status: escrowStatusFromRecord({
      providerStatus: record.status,
      deliveryId,
      cancellationId,
    }),
    providerStatus: record.status,
    description: nullable(record.description),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toPublicNddWallet(
  wallet: z.infer<typeof walletSchema>,
): { ref: string; nickname: string | null; contract: null } | null {
  if (!wallet.isPublicWallet || wallet.isRegulatory || wallet.isContactsOnly) return null;
  if (wallet.status && wallet.status !== 'active') return null;
  return {
    ref: wallet.id,
    nickname: nullable(wallet.nickname),
    contract: null,
  };
}

export function toBusinessWallet(wallet: z.infer<typeof walletSchema>): BusinessWallet | null {
  if (wallet.isPublicWallet || wallet.isRegulatory || wallet.isContactsOnly) {
    return null;
  }
  if (wallet.status && wallet.status !== 'active') {
    return null;
  }
  return {
    ref: wallet.id,
    nickname: nullable(wallet.nickname),
    currency: 'USD',
    availableCents: parseUsdField(wallet.balance),
    status: wallet.status ?? null,
  };
}

export function toBusinessProfile(user: z.infer<typeof userSchema>): BusinessProfile {
  return {
    userRef: user.id,
    businessRef: user.businessId,
    businessName: user.businessName,
  };
}

export function parsePaymentList(payload: unknown): PaymentJson[] {
  const parsed = n3xtPaymentListSchema.parse(payload);
  return Array.isArray(parsed) ? parsed : parsed.payments;
}

export function parseProgrammableList(payload: unknown): Array<z.infer<typeof programmableRow>> {
  return n3xtProgrammableListSchema.parse(payload);
}
