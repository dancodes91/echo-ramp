/**
 * Maps Honeycoin amounts, chains, statuses and webhook envelopes onto Echo
 * types. Honeycoin decimal numbers, chain codes (`BASE`) and charge statuses
 * stay in this file.
 */
import { timingSafeEqual } from 'node:crypto';

import { isStubMode } from '../../lib/adapter-mode.js';
import { AdapterError } from '../adapter.types.js';
import type {
  BankTransferInstruction,
  EvmErc20Instruction,
  HostedInstruction,
  MobileMoneyInstruction,
  PaymentInstruction,
  ProviderEvent,
  WebhookRequest,
  WebhookVerification,
} from '../contracts/common.js';
import {
  formatMoney,
  invertRate,
  moneyFromDecimalString,
  rateFromDecimalString,
  type Money,
  type Rate,
} from '../../domain/money.js';
import { CHAIN_BASE, fromProviderChainCode, toProviderChainCode } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import { MovementDirection, MovementStatus } from '../../types/index.js';
import type { MovementTransitionReason } from '../../domain/movement-state.js';

export const PROVIDER = 'honeycoin' as const;

export const HONEYCOIN_CHAIN = 'BASE';
export const QUOTE_TTL_MS = 60_000;
export const FIAT_DECIMALS = 2;

export type HoneycoinOnrampMethod = 'momo' | 'bank' | 'opay';
export type HoneycoinOfframpDestination = 'MoMo' | 'Bank Account' | 'Paybill' | 'Till';

const CURRENCY_COUNTRY: Readonly<Record<string, string>> = {
  KES: 'KE',
  NGN: 'NG',
  UGX: 'UG',
  GHS: 'GH',
  TZS: 'TZ',
  ZAR: 'ZA',
  RWF: 'RW',
  ZMW: 'ZM',
  XOF: 'CI',
  XAF: 'CM',
  ETB: 'ET',
};

const STUB_RATES_TO_USDC: Readonly<Record<string, string>> = {
  KES: '0.00775193798',
  NGN: '0.000625',
  UGX: '0.0002739726',
  GHS: '0.064516129',
};

export function encodeHoneycoinPath(id: string): string {
  return encodeURIComponent(id);
}

export function fiatDecimals(_currency: string): number {
  return FIAT_DECIMALS;
}

export function honeycoinPublishedCountry(currency: string): string | null {
  return CURRENCY_COUNTRY[currency.trim().toUpperCase()] ?? null;
}

export function countryForCurrency(currency: string): string {
  const country = honeycoinPublishedCountry(currency);
  if (!country) {
    throw new AdapterError(
      `Honeycoin does not publish a country for ${currency}`,
      PROVIDER,
      'unsupported_currency',
      422,
    );
  }
  return country;
}

export function requireHoneycoinChain(caip2?: string): string {
  const chain = caip2 ?? CHAIN_BASE;
  const code = toProviderChainCode(PROVIDER, chain).toUpperCase();
  if (code !== HONEYCOIN_CHAIN) {
    throw new AdapterError(
      'Honeycoin corridor settlement is Base-only in this deployment',
      PROVIDER,
      'unsupported_chain',
      422,
    );
  }
  return HONEYCOIN_CHAIN;
}

export function fromHoneycoinChain(code: string | null | undefined): string {
  if (!code) {
    return CHAIN_BASE;
  }
  return fromProviderChainCode(PROVIDER, code.toUpperCase())?.caip2 ?? CHAIN_BASE;
}

export function toHoneycoinJsonAmount(amount: Money): number {
  const decimal = formatMoney(amount);
  const asNumber = Number(decimal);
  if (!Number.isFinite(asNumber)) {
    throw new AdapterError('Honeycoin amount is not a finite number', PROVIDER, 'amount_overflow', 422);
  }
  const roundTrip = moneyFromDecimalString(String(asNumber), amount.decimals, amount.asset, 'trunc');
  if (roundTrip.base !== amount.base) {
    throw new AdapterError(
      'Honeycoin JSON number cannot represent this amount exactly',
      PROVIDER,
      'amount_precision',
      422,
    );
  }
  return asNumber;
}

export function moneyFromHoneycoinJson(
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

export function rateFromHoneycoinJson(value: string | number, from: string, to: string): Rate {
  const decimal = typeof value === 'number' ? jsonNumberToDecimal(value) : value.trim();
  return rateFromDecimalString(decimal, from, to);
}

export function stubRate(from: string, to: string): Rate {
  const source = from.toUpperCase();
  const dest = to.toUpperCase();
  if (source === dest) {
    return rateFromDecimalString('1', source, dest);
  }
  if (dest === 'USDC' || dest === 'USDT') {
    const raw = STUB_RATES_TO_USDC[source] ?? '0.01';
    return rateFromDecimalString(raw, source, dest);
  }
  if (source === 'USDC' || source === 'USDT') {
    const raw = STUB_RATES_TO_USDC[dest];
    if (raw) {
      return invertRate(rateFromDecimalString(raw, dest, source));
    }
  }
  return rateFromDecimalString('1', source, dest);
}

export function mapHoneycoinStatus(raw: string | null | undefined): {
  status: MovementStatus;
  reason: MovementTransitionReason;
} {
  const status = (raw ?? '').trim().toLowerCase();
  if (status === 'successful' || status === 'success' || status === 'completed') {
    return { status: MovementStatus.Confirmed, reason: 'provider_settled' };
  }
  if (status === 'failed' || status === 'declined' || status === 'rejected') {
    return { status: MovementStatus.Failed, reason: 'provider_rejected' };
  }
  if (status === 'expired') {
    return { status: MovementStatus.Expired, reason: 'payment_window_expired' };
  }
  if (status === 'processing' || status === 'in_progress') {
    return { status: MovementStatus.Submitted, reason: 'provider_accepted' };
  }
  return { status: MovementStatus.Pending, reason: 'provider_accepted' };
}

export function toOfframpDestination(method: string): HoneycoinOfframpDestination {
  const normalised = method.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (normalised === 'momo' || normalised === 'mobilemoney') {
    return 'MoMo';
  }
  if (normalised === 'bank' || normalised === 'bankaccount') {
    return 'Bank Account';
  }
  if (normalised === 'paybill') {
    return 'Paybill';
  }
  if (normalised === 'till') {
    return 'Till';
  }
  throw new AdapterError(
    `Unsupported Honeycoin payout destination ${method}`,
    PROVIDER,
    'unsupported_method',
    422,
  );
}

export function toOnrampMethod(method: string): HoneycoinOnrampMethod {
  const normalised = method.trim().toLowerCase();
  if (normalised === 'momo' || normalised === 'bank' || normalised === 'opay') {
    return normalised;
  }
  throw new AdapterError(
    `Unsupported Honeycoin on-ramp method ${method}`,
    PROVIDER,
    'unsupported_method',
    422,
  );
}

export function requireHoneycoinAsset(asset: string): 'USDC' {
  const symbol = asset.trim().toUpperCase();
  if (symbol !== 'USDC') {
    throw new AdapterError(
      'Honeycoin settlement on Base is USDC-only in this deployment',
      PROVIDER,
      'unsupported_asset',
      422,
    );
  }
  return 'USDC';
}

export function assertTimeLimitedVirtualAccount(permanent: boolean | undefined): void {
  if (permanent === true) {
    throw new AdapterError(
      'Honeycoin returned a permanent virtual account; Echo only accepts time-limited collection accounts',
      PROVIDER,
      'unsupported_account',
      502,
    );
  }
}

export function settlementToken(asset: string, chain = CHAIN_BASE) {
  return requireToken(chain, requireHoneycoinAsset(asset));
}

export function normaliseHoneycoinCountry(countryCode: string | undefined, fiatCurrency: string): string {
  if (countryCode && countryCode.trim().length === 2) {
    return countryCode.trim().toUpperCase();
  }
  return countryForCurrency(fiatCurrency);
}

export function digitsOnlyPhone(value: string): string {
  const digits = value.replace(/[^\d]/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new AdapterError(
      'Mobile money phone numbers must include the country code and no +',
      PROVIDER,
      'invalid_phone',
      422,
    );
  }
  return digits;
}

export function verifyHoneycoinWebhook(input: WebhookRequest, secret: string | undefined): WebhookVerification {
  if (!secret) {
    // Honeycoin's header is a shared string, not a signature. Stub tests still
    // re-fetch the transaction before any money state changes.
    return isStubMode()
      ? { verified: true, reason: 'stub_unsigned' }
      : { verified: false, reason: 'webhook_secret_missing' };
  }
  const header = headerValue(input.headers, 'x-webhook-signature');
  if (!header) {
    return { verified: false, reason: 'signature_missing' };
  }
  const left = Buffer.from(header);
  const right = Buffer.from(secret);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { verified: false, reason: 'signature_mismatch' };
  }
  return { verified: true };
}

export function parseHoneycoinWebhook(payload: unknown): ProviderEvent {
  const body = asRecord(payload);
  if (!body || typeof body.event !== 'string') {
    return { kind: 'unhandled', eventType: 'unknown' };
  }
  const data = asRecord(body.data) ?? {};
  const type = typeof data.type === 'string' ? data.type.toLowerCase() : inferTypeFromEvent(body.event);
  if (type !== 'onramp' && type !== 'offramp') {
    return { kind: 'unhandled', eventType: body.event };
  }
  const transactionId = stringField(data.transactionId, data.id);
  if (!transactionId) {
    return { kind: 'unhandled', eventType: body.event };
  }
  const mapped = mapHoneycoinStatus(stringField(data.status, data.chargeStatus));
  return {
    kind: 'movement',
    ref: { provider: PROVIDER, id: transactionId },
    externalReference: stringField(data.externalReference),
    status: mapped.status,
    reason: mapped.reason,
    settledAmount: null,
    txHash: stringField(data.txId, data.transactionHash),
    refundTxHash: stringField(data.refundTransactionHash),
    failureReason: stringField(data.failureReason, data.message),
  };
}

export function webhookEventId(payload: unknown): string | null {
  const body = asRecord(payload);
  const data = asRecord(body?.data);
  const event = typeof body?.event === 'string' ? body.event : null;
  const id = stringField(data?.transactionId, data?.id);
  const status = stringField(data?.status, data?.chargeStatus);
  if (!event || !id) {
    return null;
  }
  return `${event}:${id}:${status ?? 'unknown'}`;
}

export function mobileMoneyInstruction(input: {
  amount: Money;
  phoneNumber: string;
  operator: string | null;
  expiresAt: Date | null;
}): MobileMoneyInstruction {
  return {
    kind: 'mobile_money',
    amount: input.amount,
    phoneNumber: input.phoneNumber,
    operator: input.operator,
    expiresAt: input.expiresAt,
  };
}

export function bankInstruction(input: {
  amount: Money;
  accountName: string | null;
  accountNumber: string | null;
  bankName: string | null;
  expiresAt: Date | null;
  reusable?: boolean;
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
    ifsc: null,
    reference: null,
    reusable: input.reusable ?? false,
    expiresAt: input.expiresAt,
  };
}

export function hostedInstruction(url: string, expiresAt: Date | null): HostedInstruction {
  return { kind: 'hosted', url, expiresAt };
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

export function serializeInstruction(instruction: PaymentInstruction | null): Record<string, unknown> {
  if (!instruction) {
    return {};
  }
  const expiresAt = instruction.expiresAt?.toISOString() ?? null;
  switch (instruction.kind) {
    case 'mobile_money':
      return {
        kind: instruction.kind,
        amount: formatMoney(instruction.amount),
        asset: instruction.amount.asset,
        decimals: instruction.amount.decimals,
        phone_number: instruction.phoneNumber,
        operator: instruction.operator,
        expires_at: expiresAt,
      };
    case 'bank_transfer':
      return {
        kind: instruction.kind,
        amount: formatMoney(instruction.amount),
        asset: instruction.amount.asset,
        decimals: instruction.amount.decimals,
        account_name: instruction.accountName,
        account_number: instruction.accountNumber,
        bank_name: instruction.bankName,
        reusable: instruction.reusable,
        expires_at: expiresAt,
      };
    case 'hosted':
      return { kind: instruction.kind, url: instruction.url, expires_at: expiresAt };
    case 'evm_erc20':
      return {
        kind: instruction.kind,
        chain: instruction.chain,
        token_address: instruction.tokenAddress,
        to: instruction.to,
        amount: formatMoney(instruction.amount),
        asset: instruction.amount.asset,
        decimals: instruction.amount.decimals,
        expires_at: expiresAt,
      };
    default:
      return JSON.parse(
        JSON.stringify(instruction, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
      ) as Record<string, unknown>;
  }
}

export function quoteDirection(direction: MovementDirection): 'onramp' | 'offramp' {
  if (direction === MovementDirection.FiatToCrypto) {
    return 'onramp';
  }
  if (direction === MovementDirection.CryptoToFiat) {
    return 'offramp';
  }
  throw new AdapterError('Honeycoin only supports fiat↔crypto corridors', PROVIDER, 'unsupported_direction', 422);
}

function jsonNumberToDecimal(value: number): string {
  if (!Number.isFinite(value)) {
    throw new AdapterError('Honeycoin returned a non-finite number', PROVIDER, 'schema_mismatch', 502);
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
  const raw = headers[name] ?? headers[name.toLowerCase()];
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

function inferTypeFromEvent(event: string): string | null {
  if (event.startsWith('onramp')) {
    return 'onramp';
  }
  if (event.startsWith('offramp') || event.includes('offramp')) {
    return 'offramp';
  }
  return null;
}
