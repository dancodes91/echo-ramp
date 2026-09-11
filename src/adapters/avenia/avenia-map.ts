/**
 * Maps Avenia amounts, ticket states, KYC attempts and webhook envelopes onto
 * Echo types. Avenia chain codes (`BASE`), PIX brCodes and RSA-PSS signatures
 * stay in this file.
 *
 * Settlement is chain-in / chain-out on Base. The custodial `INTERNAL` path
 * in their walkthroughs is rejected here.
 */
import { createPublicKey, createVerify, constants as cryptoConstants } from 'node:crypto';

import { isStubMode } from '../../lib/adapter-mode.js';
import { AdapterError } from '../adapter.types.js';
import type {
  Erc2612PermitInstruction,
  PaymentInstruction,
  PixInstruction,
  ProviderEvent,
  WebhookRequest,
  WebhookVerification,
} from '../contracts/common.js';
import {
  formatMoney,
  invertRate,
  moneyFromDecimalString,
  rateFromDecimalString,
  rateFromRatio,
  type Money,
  type Rate,
} from '../../domain/money.js';
import type { MovementTransitionReason } from '../../domain/movement-state.js';
import type { VerificationTransitionReason } from '../../domain/verification-state.js';
import { CHAIN_BASE, fromProviderChainCode, toProviderChainCode } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import {
  MovementCapability,
  MovementDirection,
  MovementStatus,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';

export const PROVIDER = 'avenia' as const;

export const AVENIA_CHAIN = 'BASE';
export const QUOTE_TTL_MS = 15_000;
export const FIAT_DECIMALS = 2;
export const CRYPTO_DECIMALS = 6;
export const CORRIDOR = 'BR';
export const FIAT_CURRENCY = 'BRL';

/** Placeholder spender used only in stub mode until Avenia documents the live one. */
export const STUB_PERMIT_SPENDER = '0xA11CE00000000000000000000000000000000A11';

const STUB_BRL_PER_USDC = '5.50';

export function encodeAveniaPath(id: string): string {
  return encodeURIComponent(id);
}

export function requireAveniaChain(caip2?: string): string {
  const chain = caip2 ?? CHAIN_BASE;
  const code = toProviderChainCode(PROVIDER, chain).toUpperCase();
  if (code !== AVENIA_CHAIN) {
    throw new AdapterError(
      'Avenia corridor settlement is Base-only in this deployment',
      PROVIDER,
      'unsupported_chain',
      422,
    );
  }
  return AVENIA_CHAIN;
}

export function fromAveniaChain(code: string | null | undefined): string {
  if (!code) {
    return CHAIN_BASE;
  }
  const normalised = code.trim().toUpperCase();
  if (normalised === 'INTERNAL') {
    throw new AdapterError(
      'Avenia INTERNAL (custodial) settlement is not used; stay on BASE chain-in/chain-out',
      PROVIDER,
      'unsupported_chain',
      422,
    );
  }
  return fromProviderChainCode(PROVIDER, normalised)?.caip2 ?? CHAIN_BASE;
}

export function requireAveniaAsset(asset: string): 'USDC' {
  const symbol = asset.trim().toUpperCase();
  if (symbol !== 'USDC') {
    throw new AdapterError(
      'Avenia settlement on Base is USDC-only in this deployment',
      PROVIDER,
      'unsupported_asset',
      422,
    );
  }
  return 'USDC';
}

export function requireAveniaFiat(currency: string): 'BRL' {
  const code = currency.trim().toUpperCase();
  if (code !== FIAT_CURRENCY) {
    throw new AdapterError(
      'Phase 3b Avenia corridor is BRL PIX only',
      PROVIDER,
      'unsupported_currency',
      422,
    );
  }
  return FIAT_CURRENCY;
}

export function settlementToken(asset: string, chain = CHAIN_BASE) {
  return requireToken(chain, requireAveniaAsset(asset));
}

export function toAveniaDecimal(amount: Money): string {
  return formatMoney(amount);
}

export function moneyFromAveniaDecimal(
  value: string | number | null | undefined,
  decimals: number,
  asset: string,
): Money | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const decimal = typeof value === 'number' ? jsonNumberToDecimal(value) : value.trim();
  return moneyFromDecimalString(decimal, decimals, asset, 'trunc');
}

function jsonNumberToDecimal(value: number): string {
  if (!Number.isFinite(value)) {
    throw new AdapterError('Avenia returned a non-finite number', PROVIDER, 'schema_mismatch', 502);
  }
  const text = value.toString();
  if (!text.includes('e') && !text.includes('E')) {
    return text;
  }
  const [mantissa = '0', exponentPart = '0'] = text.toLowerCase().split('e');
  const exponent = Number(exponentPart);
  const [whole = '0', fraction = ''] = mantissa.replace('-', '').split('.');
  const digits = `${whole}${fraction}`;
  const point = whole.length + exponent;
  if (point <= 0) {
    return `0.${'0'.repeat(-point)}${digits}`;
  }
  if (point >= digits.length) {
    return `${digits}${'0'.repeat(point - digits.length)}`;
  }
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

export function stubRate(from: string, to: string): Rate {
  const source = from.toUpperCase();
  const dest = to.toUpperCase();
  if (source === dest) {
    return rateFromDecimalString('1', source, dest);
  }
  if (source === 'BRL' && (dest === 'USDC' || dest === 'USDT')) {
    return invertRate(rateFromDecimalString(STUB_BRL_PER_USDC, dest, source));
  }
  if ((source === 'USDC' || source === 'USDT') && dest === 'BRL') {
    return rateFromDecimalString(STUB_BRL_PER_USDC, source, dest);
  }
  return rateFromDecimalString('1', source, dest);
}

export function rateFromQuoteAmounts(input: Money, output: Money): Rate {
  if (input.base <= 0n || output.base <= 0n) {
    throw new AdapterError('Avenia quote amounts must be positive', PROVIDER, 'invalid_quote', 502);
  }
  return rateFromRatio(output.base, input.base, input.asset, output.asset);
}

export function mapAveniaTicketStatus(raw: string | null | undefined): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  const status = (raw ?? '').trim().toUpperCase();
  if (status === 'PAID') {
    return { status: MovementStatus.Confirmed, reason: 'provider_settled' };
  }
  if (status === 'FAILED') {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  if (status === 'PARTIAL-FAILED') {
    return { status: MovementStatus.PartiallyConfirmed, reason: 'partial_delivery' };
  }
  if (status === 'CANCELED' || status === 'CANCELLED') {
    return { status: MovementStatus.Cancelled, reason: 'user_cancelled' };
  }
  if (status === 'PROCESSING' || status === 'ON-HOLD') {
    return { status: MovementStatus.Submitted, reason: 'provider_accepted' };
  }
  return { status: MovementStatus.Pending, reason: 'provider_accepted' };
}

export function mapAveniaKyc(input: {
  status?: string | null;
  result?: string | null;
}): { status: VerificationStatus; reason: VerificationTransitionReason } {
  const status = (input.status ?? '').trim().toUpperCase();
  const result = (input.result ?? '').trim().toUpperCase();
  if (status === 'EXPIRED') {
    return { status: VerificationStatus.Expired, reason: 'provider_expired' };
  }
  if (status === 'COMPLETED' && result === 'APPROVED') {
    return { status: VerificationStatus.Approved, reason: 'provider_approved' };
  }
  if (status === 'COMPLETED' && result === 'REJECTED') {
    return { status: VerificationStatus.Rejected, reason: 'provider_rejected' };
  }
  if (status === 'PROCESSING') {
    return { status: VerificationStatus.InReview, reason: 'provider_escalated' };
  }
  if (status === 'PENDING') {
    return { status: VerificationStatus.Pending, reason: 'submitted' };
  }
  return { status: VerificationStatus.Pending, reason: 'submitted' };
}

export function aveniaApprovedCapabilities(): readonly MovementCapability[] {
  return [
    MovementCapability.FiatIn,
    MovementCapability.FiatOut,
    MovementCapability.CryptoIn,
    MovementCapability.CryptoOut,
  ];
}

export function quoteDirection(direction: MovementDirection): 'onramp' | 'offramp' {
  if (direction === MovementDirection.FiatToCrypto) {
    return 'onramp';
  }
  if (direction === MovementDirection.CryptoToFiat) {
    return 'offramp';
  }
  throw new AdapterError('Avenia only supports fiat↔crypto corridors', PROVIDER, 'unsupported_direction', 422);
}

export function pixInstruction(input: {
  amount: Money;
  brCode: string;
  expiresAt: Date | null;
}): PixInstruction {
  return {
    kind: 'pix',
    amount: input.amount,
    brCode: input.brCode,
    expiresAt: input.expiresAt,
  };
}

export function permitInstruction(input: {
  tokenAddress: string;
  spender: string;
  amount: Money;
  deadline: Date;
  typedData: Readonly<Record<string, unknown>>;
  expiresAt: Date | null;
}): Erc2612PermitInstruction {
  return {
    kind: 'erc2612_permit',
    chain: CHAIN_BASE,
    tokenAddress: input.tokenAddress,
    spender: input.spender,
    amount: input.amount,
    deadline: input.deadline,
    typedData: input.typedData,
    expiresAt: input.expiresAt,
  };
}

export function usdcPermitTypedData(input: {
  owner: string;
  spender: string;
  value: bigint;
  nonce: number;
  deadline: number;
  tokenAddress: string;
  chainId: number;
  name: string;
  version: string;
}): Record<string, unknown> {
  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    domain: {
      name: input.name,
      version: input.version,
      chainId: input.chainId,
      verifyingContract: input.tokenAddress,
    },
    message: {
      owner: input.owner,
      spender: input.spender,
      value: input.value.toString(),
      nonce: input.nonce,
      deadline: input.deadline,
    },
  };
}

export function serializeAveniaInstruction(instruction: PaymentInstruction | null): Record<string, unknown> {
  if (!instruction) {
    return {};
  }
  const expiresAt = instruction.expiresAt?.toISOString() ?? null;
  if (instruction.kind === 'pix') {
    return {
      kind: instruction.kind,
      amount: formatMoney(instruction.amount),
      asset: instruction.amount.asset,
      decimals: instruction.amount.decimals,
      br_code: instruction.brCode,
      expires_at: expiresAt,
    };
  }
  if (instruction.kind === 'erc2612_permit') {
    return {
      kind: instruction.kind,
      chain: instruction.chain,
      token_address: instruction.tokenAddress,
      spender: instruction.spender,
      amount: formatMoney(instruction.amount),
      asset: instruction.amount.asset,
      decimals: instruction.amount.decimals,
      deadline: instruction.deadline.toISOString(),
      typed_data: instruction.typedData,
      expires_at: expiresAt,
    };
  }
  return JSON.parse(
    JSON.stringify(instruction, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
  ) as Record<string, unknown>;
}

export function parseAveniaWebhook(payload: unknown): ProviderEvent {
  const envelope = unwrapEvent(payload);
  if (!envelope) {
    return { kind: 'unhandled', eventType: 'unknown' };
  }
  const subscription = typeof envelope.subscription === 'string' ? envelope.subscription.toUpperCase() : '';
  const data = asRecord(envelope.data) ?? {};
  const type = typeof data.type === 'string' ? data.type : subscription;

  if (subscription === 'KYC' || type.startsWith('KYC-')) {
    const attempt = asRecord(data.attempt) ?? {};
    const userId = stringField(data.subAccountId, attempt.userId, envelope.accountId);
    if (!userId) {
      return { kind: 'unhandled', eventType: type };
    }
    const mapped = mapAveniaKyc({
      status: stringField(attempt.status),
      result: stringField(attempt.result),
    });
    return {
      kind: 'verification',
      subject: { provider: PROVIDER, id: userId },
      subjectType: VerificationSubjectType.Individual,
      status: mapped.status,
      reason: mapped.reason,
      capabilities: mapped.status === VerificationStatus.Approved ? aveniaApprovedCapabilities() : [],
    };
  }

  if (subscription === 'TICKET' || type.startsWith('TICKET-') || type.startsWith('DEPOSIT-') || type.startsWith('DELIVERY-')) {
    const ticket = asRecord(data.ticket) ?? {};
    const ticketId = stringField(ticket.id);
    if (!ticketId) {
      return { kind: 'unhandled', eventType: type };
    }
    const mapped = mapAveniaTicketStatus(stringField(ticket.status));
    return {
      kind: 'movement',
      ref: { provider: PROVIDER, id: ticketId },
      externalReference: stringField(ticket.externalId),
      status: mapped.status,
      reason: mapped.reason,
      settledAmount: null,
      txHash: ticketTxHash(ticket),
      refundTxHash: null,
      failureReason: stringField(ticket.failureReason, ticket.reason),
    };
  }

  return { kind: 'unhandled', eventType: type || subscription || 'unknown' };
}

export function webhookEventId(payload: unknown): string | null {
  const envelope = unwrapEvent(payload);
  if (!envelope) {
    return null;
  }
  const id = stringField(envelope.id);
  return id;
}

export function verifyAveniaWebhook(
  input: WebhookRequest,
  publicKeyPem: string | undefined,
): WebhookVerification {
  if (!publicKeyPem) {
    return isStubMode()
      ? { verified: true, reason: 'stub_unsigned' }
      : { verified: false, reason: 'public_key_missing' };
  }
  const header = headerValue(input.headers, 'signature');
  if (!header) {
    return { verified: false, reason: 'signature_missing' };
  }
  try {
    const key = createPublicKey(normalisePem(publicKeyPem));
    const verify = createVerify('SHA256');
    verify.update(input.rawBody);
    verify.end();
    const ok = verify.verify(
      {
        key,
        padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
        saltLength: cryptoConstants.RSA_PSS_SALTLEN_MAX_SIGN,
      },
      Buffer.from(header, 'base64'),
    );
    return ok ? { verified: true } : { verified: false, reason: 'signature_mismatch' };
  } catch {
    return { verified: false, reason: 'signature_invalid' };
  }
}

export function normalisePem(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}

export function parseExpiry(raw: string | number | undefined | null): Date | null {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw === 'number') {
    return new Date(raw < 1e12 ? raw * 1000 : raw);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function unwrapEvent(payload: unknown): Record<string, unknown> | null {
  const body = asRecord(payload);
  if (!body) {
    return null;
  }
  const nested = asRecord(body.event);
  return nested ?? (typeof body.subscription === 'string' || typeof body.id === 'string' ? body : null);
}

function ticketTxHash(ticket: Record<string, unknown>): string | null {
  const receiver = asRecord(ticket.blockchainReceiverInfo);
  const sender = asRecord(ticket.blockchainSenderInfo);
  return stringField(receiver?.txHash, sender?.txHash);
}

function headerValue(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string,
): string | null {
  const raw = headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()];
  if (Array.isArray(raw)) {
    return raw[0] ?? null;
  }
  return raw ?? null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function stringField(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return null;
}
