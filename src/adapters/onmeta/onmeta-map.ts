/**
 * Maps OnMeta amounts, order statuses, KYC events and HMAC webhooks onto
 * Echo types. JSON numbers, numeric chain ids and UTR/tx-hash requirements
 * stay in this file.
 *
 * Settlement is USDC on Base. Merchant-wallet / custodial float is rejected.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { isStubMode } from '../../lib/adapter-mode.js';
import { AdapterError } from '../adapter.types.js';
import type {
  BankTransferInstruction,
  EvmErc20Instruction,
  PaymentInstruction,
  ProviderEvent,
  UpiInstruction,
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
import { CHAIN_BASE, fromProviderChainCode, requireChain, toProviderChainCode } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import {
  MovementCapability,
  MovementDirection,
  MovementStatus,
  VerificationStatus,
  VerificationSubjectType,
} from '../../types/index.js';

export const PROVIDER = 'onmeta' as const;

export const ONMETA_CHAIN_ID = 8453;
export const BUY_QUOTE_TTL_MS = 60_000;
export const SELL_QUOTE_TTL_MS = 30_000;
export const ORDER_TTL_MS = 3 * 60 * 60 * 1000;
export const FIAT_DECIMALS = 2;
export const CRYPTO_DECIMALS = 6;
export const CORRIDOR = 'IN';
export const FIAT_CURRENCY = 'INR';

export type OnmetaPaymentMode = 'INR_UPI' | 'INR_IMPS';

const STUB_INR_PER_USDC = '90.00';

export function encodeOnmetaPath(id: string): string {
  return encodeURIComponent(id);
}

export function requireOnmetaChain(caip2?: string): number {
  const chain = caip2 ?? CHAIN_BASE;
  const code = toProviderChainCode(PROVIDER, chain);
  const id = Number(code);
  if (id !== ONMETA_CHAIN_ID) {
    throw new AdapterError(
      'OnMeta corridor settlement is Base-only in this deployment',
      PROVIDER,
      'unsupported_chain',
      422,
    );
  }
  return ONMETA_CHAIN_ID;
}

export function fromOnmetaChain(chainId: number | string | null | undefined): string {
  if (chainId === null || chainId === undefined || chainId === '') {
    return CHAIN_BASE;
  }
  return fromProviderChainCode(PROVIDER, String(chainId))?.caip2 ?? CHAIN_BASE;
}

export function requireOnmetaAsset(asset: string): 'USDC' {
  const symbol = asset.trim().toUpperCase();
  if (symbol !== 'USDC') {
    throw new AdapterError(
      'OnMeta settlement on Base is USDC-only in this deployment',
      PROVIDER,
      'unsupported_asset',
      422,
    );
  }
  return 'USDC';
}

export function requireOnmetaFiat(currency: string): 'INR' {
  const code = currency.trim().toUpperCase();
  if (code !== FIAT_CURRENCY) {
    throw new AdapterError('Phase 3c OnMeta corridor is INR only', PROVIDER, 'unsupported_currency', 422);
  }
  return FIAT_CURRENCY;
}

export function requirePaymentMode(method?: string): OnmetaPaymentMode {
  const mode = (method ?? 'INR_UPI').trim().toUpperCase();
  if (mode === 'UPI' || mode === 'INR_UPI') {
    return 'INR_UPI';
  }
  if (mode === 'IMPS' || mode === 'BANK' || mode === 'INR_IMPS') {
    return 'INR_IMPS';
  }
  throw new AdapterError('OnMeta INR payment mode must be INR_UPI or INR_IMPS', PROVIDER, 'unsupported_method', 422);
}

export function settlementToken(asset: string, chain = CHAIN_BASE) {
  return requireToken(chain, requireOnmetaAsset(asset));
}

export function toOnmetaJsonAmount(amount: Money): number {
  const decimal = formatMoney(amount);
  const asNumber = Number(decimal);
  if (!Number.isFinite(asNumber)) {
    throw new AdapterError('OnMeta amount is not a finite number', PROVIDER, 'amount_overflow', 422);
  }
  let roundTrip: Money;
  try {
    roundTrip = moneyFromDecimalString(String(asNumber), amount.decimals, amount.asset, 'trunc');
  } catch {
    throw new AdapterError(
      'OnMeta JSON number cannot represent this amount exactly',
      PROVIDER,
      'amount_precision',
      422,
    );
  }
  if (roundTrip.base !== amount.base) {
    throw new AdapterError(
      'OnMeta JSON number cannot represent this amount exactly',
      PROVIDER,
      'amount_precision',
      422,
    );
  }
  return asNumber;
}

export function moneyFromOnmetaJson(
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

export function rateFromOnmetaJson(value: string | number, from: string, to: string): Rate {
  const decimal = typeof value === 'number' ? jsonNumberToDecimal(value) : value.trim();
  return rateFromDecimalString(decimal, from, to);
}

export function stubRate(from: string, to: string): Rate {
  const source = from.toUpperCase();
  const dest = to.toUpperCase();
  if (source === dest) {
    return rateFromDecimalString('1', source, dest);
  }
  if (source === 'INR' && dest === 'USDC') {
    return invertRate(rateFromDecimalString(STUB_INR_PER_USDC, dest, source));
  }
  if (source === 'USDC' && dest === 'INR') {
    return rateFromDecimalString(STUB_INR_PER_USDC, source, dest);
  }
  return rateFromDecimalString('1', source, dest);
}

export function rateFromQuoteAmounts(input: Money, output: Money): Rate {
  if (input.base <= 0n || output.base <= 0n) {
    throw new AdapterError('OnMeta quote amounts must be positive', PROVIDER, 'invalid_quote', 502);
  }
  return rateFromRatio(output.base, input.base, input.asset, output.asset);
}

export function mapOnmetaOrderStatus(raw: string | null | undefined): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  const status = (raw ?? '').trim();
  if (status === 'completed') {
    return { status: MovementStatus.Confirmed, reason: 'provider_settled' };
  }
  if (status === 'expired') {
    return { status: MovementStatus.Expired, reason: 'payment_window_expired' };
  }
  if (status === 'cancelled') {
    return { status: MovementStatus.Cancelled, reason: 'amount_mismatch' };
  }
  if (
    status === 'fiatRefundInitiated' ||
    status === 'refunding' ||
    status === 'refunded' ||
    status === 'fiatFailed'
  ) {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  if (
    status === 'fiatReceived' ||
    status === 'orderReceived' ||
    status === 'transferred' ||
    status === 'fiatPending' ||
    status === 'fiatDeemed'
  ) {
    // Off-ramp `fiatPending` means crypto already arrived; on-ramp uses the
    // same name while waiting for INR. Callers pass direction via context —
    // both are in-flight after create, so Submitted is correct except the
    // first on-ramp wait (`fiatPending` before pay) which we treat as Pending
    // only when the raw status is the initial on-ramp wait. That distinction
    // is applied in `mapOnmetaOnrampWait`.
    return { status: MovementStatus.Submitted, reason: 'provider_accepted' };
  }
  if (status === 'cryptoInit' || status === 'fiatPendingOnramp') {
    return { status: MovementStatus.Pending, reason: 'provider_accepted' };
  }
  return { status: MovementStatus.Pending, reason: 'provider_accepted' };
}

export function mapOnmetaStatus(raw: string | null | undefined, direction?: MovementDirection) {
  if (raw === 'fiatPending' && direction === MovementDirection.FiatToCrypto) {
    return { status: MovementStatus.Pending, reason: 'provider_accepted' as MovementTransitionReason };
  }
  return mapOnmetaOrderStatus(raw);
}

/** UTR POST is only needed while OnMeta is still waiting for the INR pay. */
export function onmetaUtrAlreadyAccepted(providerStatus: string | null | undefined): boolean {
  const status = (providerStatus ?? '').trim();
  return (
    status === 'fiatReceived' ||
    status === 'orderReceived' ||
    status === 'transferred' ||
    status === 'completed'
  );
}

/** Tx-hash POST is only needed at the initial off-ramp wait (`cryptoInit`). */
export function onmetaTxHashAlreadyAccepted(providerStatus: string | null | undefined): boolean {
  const status = (providerStatus ?? '').trim();
  return status.length > 0 && status !== 'cryptoInit';
}

export function isOnmetaInstrumentVerified(status: string | null | undefined): boolean {
  return (status ?? '').trim().toUpperCase() === 'SUCCESS';
}

export function mapOnmetaKyc(eventName?: string | null, verified?: string | boolean | null): {
  status: VerificationStatus;
  reason: VerificationTransitionReason;
} {
  const event = (eventName ?? '').trim();
  if (event === 'KYCCompleted' || verified === true || verified === 'true') {
    return { status: VerificationStatus.Approved, reason: 'provider_approved' };
  }
  if (event === 'KYCFailed' || event === 'Face not matched' || event === 'Liveliness check failed') {
    return { status: VerificationStatus.Rejected, reason: 'provider_rejected' };
  }
  if (event === 'KYCInit' || event === 'DigiLockerCompleted' || event === 'Face matched') {
    return { status: VerificationStatus.InReview, reason: 'provider_escalated' };
  }
  if (verified === false || verified === 'false') {
    return { status: VerificationStatus.Pending, reason: 'submitted' };
  }
  return { status: VerificationStatus.Pending, reason: 'submitted' };
}

export function onmetaApprovedCapabilities(): readonly MovementCapability[] {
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
  throw new AdapterError('OnMeta only supports fiat↔crypto corridors', PROVIDER, 'unsupported_direction', 422);
}

export function bankInstruction(input: {
  amount: Money;
  accountName: string | null;
  accountNumber: string | null;
  bankName: string | null;
  ifsc: string | null;
  reference: string | null;
  expiresAt: Date | null;
}): BankTransferInstruction {
  return {
    kind: 'bank_transfer',
    amount: input.amount,
    accountName: input.accountName,
    accountNumber: input.accountNumber,
    bankName: input.bankName,
    routingNumber: null,
    iban: null,
    bic: null,
    ifsc: input.ifsc,
    reference: input.reference,
    reusable: false,
    expiresAt: input.expiresAt,
  };
}

export function upiInstruction(input: {
  amount: Money;
  upiCode: string | null;
  deepLinks?: readonly { name: string; url: string }[];
  expiresAt: Date | null;
}): UpiInstruction {
  return {
    kind: 'upi',
    amount: input.amount,
    upiCode: input.upiCode,
    deepLinks: input.deepLinks ?? [],
    requiresUtr: true,
    expiresAt: input.expiresAt,
  };
}

export function evmSendInstruction(input: {
  tokenAddress: string;
  to: string;
  amount: Money;
  expiresAt: Date | null;
}): EvmErc20Instruction {
  return {
    kind: 'evm_erc20',
    chain: CHAIN_BASE,
    tokenAddress: input.tokenAddress,
    to: input.to,
    amount: input.amount,
    expiresAt: input.expiresAt,
  };
}

export function serializeOnmetaInstruction(instruction: PaymentInstruction | null): Record<string, unknown> {
  if (!instruction) {
    return {};
  }
  const expiresAt = instruction.expiresAt?.toISOString() ?? null;
  if (instruction.kind === 'upi') {
    return {
      kind: instruction.kind,
      amount: formatMoney(instruction.amount),
      asset: instruction.amount.asset,
      decimals: instruction.amount.decimals,
      upi_code: instruction.upiCode,
      deep_links: instruction.deepLinks,
      requires_utr: instruction.requiresUtr,
      expires_at: expiresAt,
    };
  }
  if (instruction.kind === 'bank_transfer') {
    return {
      kind: instruction.kind,
      amount: formatMoney(instruction.amount),
      asset: instruction.amount.asset,
      decimals: instruction.amount.decimals,
      account_name: instruction.accountName,
      account_number: instruction.accountNumber,
      bank_name: instruction.bankName,
      ifsc: instruction.ifsc,
      reference: instruction.reference,
      reusable: false,
      expires_at: expiresAt,
    };
  }
  if (instruction.kind === 'evm_erc20') {
    return {
      kind: instruction.kind,
      chain: instruction.chain,
      token_address: instruction.tokenAddress,
      to: instruction.to,
      amount: formatMoney(instruction.amount),
      asset: instruction.amount.asset,
      decimals: instruction.amount.decimals,
      requires_tx_hash: true,
      expires_at: expiresAt,
    };
  }
  return JSON.parse(
    JSON.stringify(instruction, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
  ) as Record<string, unknown>;
}

export function parseOnmetaWebhook(payload: unknown): ProviderEvent {
  const body = asRecord(payload);
  if (!body) {
    return { kind: 'unhandled', eventType: 'unknown' };
  }
  const eventName = stringField(body.eventName, body.eventType, body.event);
  if (eventName && (eventName.startsWith('KYC') || eventName.includes('Face') || eventName.includes('Liveliness') || eventName === 'DigiLockerCompleted')) {
    const email = stringField(body.email)?.toLowerCase();
    if (!email) {
      return { kind: 'unhandled', eventType: eventName };
    }
    const mapped = mapOnmetaKyc(eventName);
    return {
      kind: 'verification',
      subject: { provider: PROVIDER, id: email },
      subjectType: VerificationSubjectType.Individual,
      status: mapped.status,
      reason: mapped.reason,
      capabilities: mapped.status === VerificationStatus.Approved ? onmetaApprovedCapabilities() : [],
    };
  }

  const orderId = stringField(body.orderId);
  if (!orderId) {
    return { kind: 'unhandled', eventType: eventName ?? 'unknown' };
  }
  const mapped = mapOnmetaStatus(stringField(body.status), eventName === 'offramp' ? MovementDirection.CryptoToFiat : MovementDirection.FiatToCrypto);
  const meta = asRecord(body.metaData);
  return {
    kind: 'movement',
    ref: { provider: PROVIDER, id: orderId },
    externalReference: stringField(meta?.echo_external_ref, meta?.echoExternalRef),
    status: mapped.status,
    reason: mapped.reason,
    settledAmount: null,
    txHash: stringField(body.txnHash, body.transactionHash, body.txnhash),
    refundTxHash: null,
    failureReason: stringField(body.reason),
  };
}

export function webhookEventId(payload: unknown): string | null {
  const body = asRecord(payload);
  if (!body) {
    return null;
  }
  const eventName = stringField(body.eventName, body.eventType);
  const email = stringField(body.email);
  if (eventName && email) {
    return `${eventName}:${email.toLowerCase()}`;
  }
  const orderId = stringField(body.orderId);
  const status = stringField(body.status);
  if (orderId && status) {
    return `${orderId}:${status}`;
  }
  return orderId;
}

export function verifyOnmetaWebhook(input: WebhookRequest, secret: string | undefined): WebhookVerification {
  if (!secret) {
    return isStubMode() ? { verified: true, reason: 'stub_unsigned' } : { verified: false, reason: 'secret_missing' };
  }
  const header = headerValue(input.headers, 'x-onmeta-signature');
  if (!header) {
    return { verified: false, reason: 'signature_missing' };
  }
  const expected = createHmac('sha256', secret).update(input.rawBody).digest('hex');
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(header, 'utf8');
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { verified: false, reason: 'signature_mismatch' };
  }
  return { verified: true };
}

export function widgetBaseUrl(apiBaseUrl: string, override?: string): string {
  if (override) {
    return override.replace(/\/$/, '');
  }
  if (apiBaseUrl.includes('stg.')) {
    return 'https://stg.platform.onmeta.in';
  }
  return 'https://platform.onmeta.in';
}

export function kycWidgetUrl(input: {
  apiBaseUrl: string;
  widgetBaseUrl?: string;
  apiKey: string;
  email: string;
  redirectUrl?: string;
}): string {
  const base = widgetBaseUrl(input.apiBaseUrl, input.widgetBaseUrl);
  const params = new URLSearchParams({
    apiKey: input.apiKey,
    userEmail: input.email,
  });
  if (input.redirectUrl) {
    params.set('successRedirectUrl', input.redirectUrl);
    params.set('failureRedirectUrl', input.redirectUrl);
  }
  return `${base}/kyc/?${params.toString()}`;
}

export function evmChainId(): number {
  return requireChain(CHAIN_BASE).evmChainId;
}

function jsonNumberToDecimal(value: number): string {
  if (!Number.isFinite(value)) {
    throw new AdapterError('OnMeta returned a non-finite number', PROVIDER, 'schema_mismatch', 502);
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
