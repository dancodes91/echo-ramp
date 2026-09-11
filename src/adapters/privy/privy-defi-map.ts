/**
 * Maps Privy swap, transfer and Earn envelopes onto Echo money, chains and
 * movement statuses. Privy asset names, CAIP-2 strings and decimal/base-unit
 * formats stay in this file.
 */
import { config } from '../../config/index.js';
import { AdapterError } from '../adapter.types.js';
import type { AssetRef } from '../contracts/common.js';
import { formatMoney, moneyFromBaseUnits, moneyFromDecimalString, type Money } from '../../domain/money.js';
import {
  CHAIN_BASE,
  CHAIN_BASE_SEPOLIA,
  CHAIN_ETHEREUM,
  CHAIN_ETHEREUM_SEPOLIA,
  CHAIN_POLYGON,
  CHAIN_POLYGON_AMOY,
  fromProviderChainCode,
  getChain,
  isChainEnabled,
  requireChain,
  toProviderChainCode,
} from '../../lib/chains.js';
import { requireToken, tokenByAddress, type TokenDefinition } from '../../lib/tokens.js';
import { MovementStatus } from '../../types/index.js';
import { mapPrivyActionStatus } from './privy-kyc-map.js';

export const PROVIDER = 'privy' as const;

export const NATIVE_ASSET = 'ETH';
export const NATIVE_DECIMALS = 18;
export const NATIVE_ADDRESS = 'native';

export type PrivyAmountType = 'exact_input' | 'exact_output';

export type PrivyDefiActionKind = 'swap' | 'transfer' | 'earn_deposit' | 'earn_withdraw' | 'incentive_claim';

export type PrivyActionStage = 'created' | 'succeeded' | 'rejected' | 'failed';

export interface DefiAsset {
  readonly symbol: string;
  readonly decimals: number;
  readonly chain: string;
  /** Privy swap `asset_address`: ERC-20 or `"native"`. */
  readonly assetAddress: string;
  /** Privy transfer named asset (`usdc`, `eth`) when the token is well-known. */
  readonly namedAsset: string | null;
}

export interface FeeConfiguration {
  readonly type: 'total_fee_bps';
  readonly value: number;
}

export interface PrivyDefiWebhookEvent {
  readonly kind: PrivyDefiActionKind;
  readonly stage: PrivyActionStage;
  readonly actionId: string;
  readonly walletId: string | null;
  readonly fromAmount: Money | null;
  readonly toAmount: Money | null;
  readonly fromChain: string | null;
  readonly toChain: string | null;
  readonly vaultId: string | null;
  readonly txHash: string | null;
  readonly failureReason: string | null;
  readonly retryable: boolean;
}

const TRANSFER_CHAIN_CODES: Readonly<Record<string, string>> = {
  'eip155:1': 'ethereum',
  'eip155:8453': 'base',
  'eip155:137': 'polygon',
  'eip155:11155111': 'ethereum_sepolia',
  'eip155:84532': 'base_sepolia',
  'eip155:80002': 'polygon_amoy',
};

const TRANSFER_CHAIN_FROM_CODE: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TRANSFER_CHAIN_CODES).map(([caip2, code]) => [code, caip2]),
);

const NAMED_ASSETS: Readonly<Record<string, { symbol: string; decimals: number }>> = {
  usdc: { symbol: 'USDC', decimals: 6 },
  usdt: { symbol: 'USDT', decimals: 6 },
  eth: { symbol: NATIVE_ASSET, decimals: NATIVE_DECIMALS },
};

export function encodePrivyPath(id: string): string {
  return encodeURIComponent(id);
}

export function isNativeAsset(symbol: string): boolean {
  const normalised = symbol.trim().toUpperCase();
  return normalised === NATIVE_ASSET || normalised === 'NATIVE' || normalised === 'ETH';
}

export function developerFeeConfiguration(): FeeConfiguration | null {
  const value = config.PRIVY_DEVELOPER_FEE_BPS;
  if (!Number.isInteger(value) || value <= 0) {
    return null;
  }
  return { type: 'total_fee_bps', value };
}

export function toTransferChainCode(caip2: string): string {
  const code = TRANSFER_CHAIN_CODES[caip2];
  if (!code) {
    throw new AdapterError(
      `Privy transfer does not support ${requireChain(caip2).name}`,
      PROVIDER,
      'unsupported_chain',
      422,
    );
  }
  return code;
}

export function fromTransferChainCode(code: string | null | undefined): string | null {
  if (!code) {
    return null;
  }
  const normalised = code.trim().toLowerCase().replace(/-/g, '_');
  if (TRANSFER_CHAIN_FROM_CODE[normalised]) {
    return TRANSFER_CHAIN_FROM_CODE[normalised];
  }
  return fromProviderChainCode(PROVIDER, code)?.caip2 ?? null;
}

export function toEarnClaimChain(caip2: string): string {
  const chain = requireChain(caip2);
  if (chain.caip2 === CHAIN_BASE || chain.caip2 === CHAIN_BASE_SEPOLIA) {
    return 'base';
  }
  if (chain.caip2 === CHAIN_ETHEREUM || chain.caip2 === CHAIN_ETHEREUM_SEPOLIA) {
    return 'ethereum';
  }
  if (chain.caip2 === CHAIN_POLYGON || chain.caip2 === CHAIN_POLYGON_AMOY) {
    return 'polygon';
  }
  return toProviderChainCode(PROVIDER, caip2).replace(/-/g, '_');
}

export function resolveDefiAsset(input: {
  readonly asset: string;
  readonly chain: string;
  readonly decimals?: number;
}): DefiAsset {
  if (!isChainEnabled(input.chain) && !getChain(input.chain)) {
    throw new AdapterError(`Unsupported chain ${input.chain}`, PROVIDER, 'unsupported_chain', 422);
  }
  const raw = input.asset.trim();
  if (isNativeAsset(raw)) {
    return {
      symbol: NATIVE_ASSET,
      decimals: NATIVE_DECIMALS,
      chain: input.chain,
      assetAddress: NATIVE_ADDRESS,
      namedAsset: 'eth',
    };
  }
  if (raw.startsWith('0x')) {
    const known = tokenByAddress(input.chain, raw);
    if (known) {
      return fromTokenDefinition(known);
    }
    if (input.decimals === undefined) {
      throw new AdapterError(
        'Custom token swaps require an explicit decimals value',
        PROVIDER,
        'decimals_required',
        422,
      );
    }
    return {
      symbol: raw.toUpperCase(),
      decimals: input.decimals,
      chain: input.chain,
      assetAddress: raw,
      namedAsset: null,
    };
  }
  const token = requireToken(input.chain, raw);
  return fromTokenDefinition(token);
}

function fromTokenDefinition(token: TokenDefinition): DefiAsset {
  return {
    symbol: token.symbol,
    decimals: token.decimals,
    chain: token.chain,
    assetAddress: token.address,
    namedAsset: token.symbol.toLowerCase(),
  };
}

export function toAssetRef(asset: DefiAsset): AssetRef {
  return { asset: asset.symbol, decimals: asset.decimals, chain: asset.chain };
}

export function moneyFromSwapBaseUnits(
  base: string | null | undefined,
  asset: DefiAsset,
): Money | null {
  if (base === undefined || base === null || base === '') {
    return null;
  }
  return moneyFromBaseUnits(base, asset.decimals, asset.symbol);
}

export function moneyFromTransferDecimal(
  amount: string | null | undefined,
  namedOrSymbol: string,
  chain: string,
): Money | null {
  if (!amount) {
    return null;
  }
  const known = NAMED_ASSETS[namedOrSymbol.trim().toLowerCase()];
  if (known) {
    return moneyFromDecimalString(amount, known.decimals, known.symbol);
  }
  const resolved = resolveDefiAsset({ asset: namedOrSymbol, chain });
  return moneyFromDecimalString(amount, resolved.decimals, resolved.symbol);
}

export function toPrivyDecimalAmount(amount: Money): string {
  return formatMoney(amount);
}

export function toPrivyBaseAmount(amount: Money): string {
  return amount.base.toString();
}

export function mapDefiActionStatus(raw: string | null | undefined): ReturnType<typeof mapPrivyActionStatus> {
  return mapPrivyActionStatus(raw);
}

export function actionRetryable(input: {
  readonly status: string;
  readonly onChainBroadcast: boolean;
}): boolean {
  const status = input.status.trim().toLowerCase();
  return status === 'rejected' && !input.onChainBroadcast;
}

export function parseActionStage(type: string): PrivyActionStage {
  if (type.endsWith('.succeeded') || type.endsWith('_succeeded')) {
    return 'succeeded';
  }
  if (type.endsWith('.rejected') || type.endsWith('_rejected')) {
    return 'rejected';
  }
  if (type.endsWith('.failed') || type.endsWith('_failed')) {
    return 'failed';
  }
  return 'created';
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

function failureReason(body: Record<string, unknown>, data: Record<string, unknown>): string | null {
  const raw = body.failure_reason ?? data.failure_reason ?? data.reason;
  if (typeof raw === 'string') {
    return raw;
  }
  const record = asRecord(raw);
  if (record && typeof record.message === 'string') {
    return record.message;
  }
  return null;
}

function webhookKind(type: string): PrivyDefiActionKind | null {
  if (type.startsWith('wallet_action.swap.')) {
    return 'swap';
  }
  if (type.startsWith('wallet_action.transfer.')) {
    return 'transfer';
  }
  if (type.startsWith('wallet_action.earn_deposit.')) {
    return 'earn_deposit';
  }
  if (type.startsWith('wallet_action.earn_withdraw.')) {
    return 'earn_withdraw';
  }
  if (type.startsWith('wallet_action.earn_incentive_claim.')) {
    return 'incentive_claim';
  }
  return null;
}

export function parseDefiWebhook(payload: unknown): PrivyDefiWebhookEvent | null {
  const body = asRecord(payload);
  if (!body || typeof body.type !== 'string') {
    return null;
  }
  const kind = webhookKind(body.type);
  if (!kind) {
    return null;
  }
  const data = asRecord(body.data) ?? body;
  const actionId = stringField(body.id, data.id);
  if (!actionId) {
    return null;
  }
  const stage = parseActionStage(body.type);
  const walletId = stringField(body.wallet_id, data.wallet_id);
  const fromChain =
    caip2OrTransferChain(stringField(body.caip2, data.caip2, body.source_chain, data.source_chain)) ??
    fromTransferChainCode(stringField(body.chain, data.chain));
  const toChain =
    caip2OrTransferChain(
      stringField(body.destination_caip2, data.destination_caip2, body.destination_chain, data.destination_chain),
    ) ?? fromChain;

  return {
    kind,
    stage,
    actionId,
    walletId,
    fromAmount: extractFromAmount(kind, body, data, fromChain),
    toAmount: extractToAmount(kind, body, data, toChain ?? fromChain),
    fromChain,
    toChain,
    vaultId: stringField(body.vault_id, data.vault_id),
    txHash: stringField(body.transaction_hash, data.transaction_hash, body.tx_hash, data.tx_hash),
    failureReason: failureReason(body, data),
    retryable: actionRetryable({ status: stage, onChainBroadcast: stage === 'failed' }),
  };
}

function caip2OrTransferChain(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  if (raw.startsWith('eip155:')) {
    return raw;
  }
  return fromTransferChainCode(raw);
}

function extractFromAmount(
  kind: PrivyDefiActionKind,
  body: Record<string, unknown>,
  data: Record<string, unknown>,
  chain: string | null,
): Money | null {
  if (!chain) {
    return null;
  }
  if (kind === 'swap') {
    const token = stringField(body.input_token, data.input_token) ?? NATIVE_ADDRESS;
    const amount = stringField(body.input_amount, data.input_amount);
    const asset = resolveWebhookSwapAsset(token, chain);
    return amount ? moneyFromSwapBaseUnits(amount, asset) : null;
  }
  if (kind === 'transfer') {
    const asset = stringField(body.source_asset, data.source_asset, body.asset, data.asset) ?? 'usdc';
    const amount = stringField(body.source_amount, data.source_amount, body.amount, data.amount);
    return moneyFromTransferDecimal(amount, asset, chain);
  }
  const asset = stringField(body.asset, data.asset) ?? 'usdc';
  const amount = stringField(body.amount, data.amount);
  const rawAmount = stringField(body.raw_amount, data.raw_amount);
  if (rawAmount) {
    const decimals = typeof body.decimals === 'number' ? body.decimals : typeof data.decimals === 'number' ? data.decimals : 6;
    return moneyFromBaseUnits(rawAmount, decimals, asset.toUpperCase());
  }
  return moneyFromTransferDecimal(amount, asset, chain);
}

function extractToAmount(
  kind: PrivyDefiActionKind,
  body: Record<string, unknown>,
  data: Record<string, unknown>,
  chain: string | null,
): Money | null {
  if (!chain) {
    return null;
  }
  if (kind === 'swap') {
    const token = stringField(body.output_token, data.output_token) ?? NATIVE_ADDRESS;
    const amount = stringField(body.output_amount, data.output_amount);
    const asset = resolveWebhookSwapAsset(token, chain);
    return amount ? moneyFromSwapBaseUnits(amount, asset) : null;
  }
  if (kind === 'transfer') {
    const asset =
      stringField(body.destination_asset, data.destination_asset, body.source_asset, data.source_asset) ?? 'usdc';
    const amount = stringField(body.destination_amount, data.destination_amount);
    return moneyFromTransferDecimal(amount, asset, chain);
  }
  return null;
}

function resolveWebhookSwapAsset(token: string, chain: string): DefiAsset {
  if (token === NATIVE_ADDRESS || isNativeAsset(token)) {
    return resolveDefiAsset({ asset: NATIVE_ASSET, chain });
  }
  const known = tokenByAddress(chain, token);
  if (known) {
    return fromTokenDefinition(known);
  }
  return {
    symbol: token.toUpperCase(),
    decimals: token.startsWith('0x') ? 18 : 6,
    chain,
    assetAddress: token,
    namedAsset: null,
  };
}

export function toMovementFromStage(stage: PrivyActionStage): {
  status: MovementStatus;
  reason: ReturnType<typeof mapPrivyActionStatus>['reason'];
} {
  return mapPrivyActionStatus(stage);
}
