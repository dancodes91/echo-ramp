/**
 * Privy same-chain and cross-chain swaps.
 *
 * Quotes and executions use CAIP-2 + token addresses + integer base units.
 * The adapter never guesses slippage; the caller must name it.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { isStubMode } from '../../lib/adapter-mode.js';
import { formatMoney, moneyFromBaseUnits, type Money } from '../../domain/money.js';
import { MovementStatus } from '../../types/index.js';
import type {
  SwapExecuteInput,
  SwapExecution,
  SwapProvider,
  SwapQuote,
  SwapQuoteInput,
} from '../contracts/swap.provider.js';
import type { ProviderRef, UserAuthorization } from '../contracts/common.js';
import { AdapterError } from '../adapter.types.js';
import { getPrivyClient, withUserAuthorization, type PrivyClient } from './privy.client.js';
import {
  developerFeeConfiguration,
  encodePrivyPath,
  mapDefiActionStatus,
  moneyFromSwapBaseUnits,
  NATIVE_ADDRESS,
  parseDefiWebhook,
  PROVIDER,
  resolveDefiAsset,
  toPrivyBaseAmount,
  type DefiAsset,
  type PrivyAmountType,
  type PrivyDefiWebhookEvent,
} from './privy-defi-map.js';

const swapQuoteSchema = z.object({
  caip2: z.string().min(1),
  input_token: z.string().min(1),
  output_token: z.string().min(1),
  input_amount: z.string().min(1),
  est_output_amount: z.string().min(1),
  minimum_output_amount: z.string().min(1),
  gas_estimate: z.string().optional(),
  destination_caip2: z.string().optional(),
  expires_at: z.number().optional(),
  estimated_fees: z.array(z.unknown()).optional(),
});

const swapActionSchema = z
  .object({
    id: z.string().min(1),
    status: z.string().min(1),
    wallet_id: z.string().min(1).optional(),
    caip2: z.string().optional(),
    input_token: z.string().optional(),
    output_token: z.string().optional(),
    input_amount: z.string().nullable().optional(),
    output_amount: z.string().nullable().optional(),
    destination_caip2: z.string().optional(),
    failure_reason: z.union([z.string(), z.object({ message: z.string() }).passthrough()]).optional(),
  })
  .passthrough();

export interface SwapRequestParams {
  readonly source: { readonly caip2: string; readonly asset_address: string };
  readonly destination: {
    readonly asset_address: string;
    readonly caip2?: string;
  };
  readonly base_amount: string;
  readonly amount_type: PrivyAmountType;
  readonly slippage_bps: number;
  readonly fee_configuration?: { readonly type: 'total_fee_bps'; readonly value: number };
}

interface StubQuote {
  readonly quote: SwapQuote;
  readonly params: SwapRequestParams;
  readonly from: DefiAsset;
  readonly to: DefiAsset;
}

const stubQuotes = new Map<string, StubQuote>();
const stubActions = new Map<string, SwapExecution>();

function tokenKey(params: SwapQuoteInput): string {
  const amount = params.fromAmount ?? params.toAmount;
  return createHash('sha256')
    .update(
      [
        params.walletRef.id,
        params.from.chain,
        params.from.asset,
        params.to.chain,
        params.to.asset,
        amount ? formatMoney(amount) : '0',
        params.fromAmount ? 'in' : 'out',
        String(params.slippageBps),
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 24);
}

function buildParams(input: SwapQuoteInput, from: DefiAsset, to: DefiAsset): SwapRequestParams {
  const amount = input.fromAmount ?? input.toAmount;
  if (!amount) {
    throw new AdapterError('A swap quote needs exactly one of fromAmount or toAmount', PROVIDER, 'amount_required', 422);
  }
  const crossChain = from.chain !== to.chain;
  const fee = crossChain ? developerFeeConfiguration() : null;
  return {
    source: { caip2: from.chain, asset_address: from.assetAddress },
    destination: {
      asset_address: to.assetAddress,
      ...(crossChain ? { caip2: to.chain } : {}),
    },
    base_amount: toPrivyBaseAmount(amount),
    amount_type: input.fromAmount ? 'exact_input' : 'exact_output',
    slippage_bps: input.slippageBps,
    ...(fee ? { fee_configuration: fee } : {}),
  };
}

function encodeProviderToken(params: SwapRequestParams, from: DefiAsset, to: DefiAsset): string {
  return JSON.stringify({ params, from, to });
}

export function decodeSwapProviderToken(token: string | null): {
  params: SwapRequestParams;
  from: DefiAsset;
  to: DefiAsset;
} {
  if (!token) {
    throw new AdapterError('Swap execute is missing the quote token', PROVIDER, 'quote_required', 422);
  }
  const parsed = JSON.parse(token) as { params: SwapRequestParams; from: DefiAsset; to: DefiAsset };
  return parsed;
}

function stubQuotedAmounts(input: SwapQuoteInput, from: DefiAsset, to: DefiAsset): {
  fromAmount: Money;
  toAmount: Money;
  minimumReceived: Money;
} {
  if (input.fromAmount) {
    const toAmount = convertStub(input.fromAmount, from, to);
    const minimum = moneyFromBaseUnits(
      (toAmount.base * BigInt(10_000 - input.slippageBps)) / 10_000n,
      to.decimals,
      to.symbol,
    );
    return { fromAmount: input.fromAmount, toAmount, minimumReceived: minimum };
  }
  if (!input.toAmount) {
    throw new AdapterError('A swap quote needs exactly one of fromAmount or toAmount', PROVIDER, 'amount_required', 422);
  }
  const fromAmount = convertStub(input.toAmount, to, from);
  return { fromAmount, toAmount: input.toAmount, minimumReceived: input.toAmount };
}

/** Deterministic stub rate: 1 ETH = 3_000 USDC; stables 1:1; otherwise 1:1 at the output scale. */
function convertStub(amount: Money, from: DefiAsset, to: DefiAsset): Money {
  if (from.symbol === to.symbol) {
    return moneyFromBaseUnits(amount.base, to.decimals, to.symbol);
  }
  if (from.symbol === 'ETH' && (to.symbol === 'USDC' || to.symbol === 'USDT')) {
    return moneyFromBaseUnits((amount.base * 3_000n) / 10n ** BigInt(from.decimals - to.decimals), to.decimals, to.symbol);
  }
  if ((from.symbol === 'USDC' || from.symbol === 'USDT') && to.symbol === 'ETH') {
    return moneyFromBaseUnits((amount.base * 10n ** BigInt(to.decimals - from.decimals)) / 3_000n, to.decimals, to.symbol);
  }
  if (from.decimals === to.decimals) {
    return moneyFromBaseUnits(amount.base, to.decimals, to.symbol);
  }
  if (from.decimals > to.decimals) {
    return moneyFromBaseUnits(amount.base / 10n ** BigInt(from.decimals - to.decimals), to.decimals, to.symbol);
  }
  return moneyFromBaseUnits(amount.base * 10n ** BigInt(to.decimals - from.decimals), to.decimals, to.symbol);
}

function mapExecution(
  raw: z.infer<typeof swapActionSchema>,
  from: DefiAsset,
  to: DefiAsset,
): SwapExecution {
  const mapped = mapDefiActionStatus(raw.status);
  const failure =
    typeof raw.failure_reason === 'string'
      ? raw.failure_reason
      : raw.failure_reason && typeof raw.failure_reason === 'object'
        ? raw.failure_reason.message
        : null;
  return {
    ref: { provider: PROVIDER, id: raw.id },
    status: mapped.status,
    fromAmount: moneyFromSwapBaseUnits(raw.input_amount, from) ?? moneyFromBaseUnits(0n, from.decimals, from.symbol),
    toAmount: moneyFromSwapBaseUnits(raw.output_amount, to),
    txHash: null,
    failureReason: failure,
    providerStatus: raw.status,
  };
}

export class PrivySwapAdapter implements SwapProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async quoteSwap(input: SwapQuoteInput): Promise<SwapQuote> {
    const from = resolveDefiAsset({
      asset: input.from.asset,
      chain: input.from.chain,
      decimals: input.from.decimals,
    });
    const to = resolveDefiAsset({
      asset: input.to.asset,
      chain: input.to.chain,
      decimals: input.to.decimals,
    });
    if (from.assetAddress === to.assetAddress && from.chain === to.chain) {
      throw new AdapterError('Swap input and output tokens must differ', PROVIDER, 'identical_tokens', 422);
    }
    const params = buildParams(input, from, to);

    if (this.stubMode) {
      const id = `swapq_stub_${tokenKey(input)}`;
      const amounts = stubQuotedAmounts(input, from, to);
      const quote: SwapQuote = {
        ref: { provider: PROVIDER, id },
        fromAmount: amounts.fromAmount,
        toAmount: amounts.toAmount,
        minimumReceived: amounts.minimumReceived,
        feeAmount: null,
        expiresAt: new Date(Date.now() + 60_000),
        providerToken: encodeProviderToken(params, from, to),
      };
      stubQuotes.set(id, { quote, params, from, to });
      return quote;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletRef.id)}/swap/quote`,
      body: { ...params },
      schema: swapQuoteSchema,
    });
    const quotedFrom = moneyFromSwapBaseUnits(raw.input_amount, from);
    const quotedTo = moneyFromSwapBaseUnits(raw.est_output_amount, to);
    const minimum = moneyFromSwapBaseUnits(raw.minimum_output_amount, to);
    if (!quotedFrom || !quotedTo || !minimum) {
      throw new AdapterError('Privy swap quote omitted amounts', PROVIDER, 'schema_mismatch', 502);
    }
    return {
      ref: { provider: PROVIDER, id: `swapq_${tokenKey(input)}` },
      fromAmount: quotedFrom,
      toAmount: quotedTo,
      minimumReceived: minimum,
      feeAmount: null,
      expiresAt: raw.expires_at ? new Date(raw.expires_at * 1000) : null,
      providerToken: encodeProviderToken(params, from, to),
    };
  }

  async executeSwap(input: SwapExecuteInput): Promise<SwapExecution> {
    const decoded = decodeSwapProviderToken(input.quote.providerToken);
    if (this.stubMode) {
      const id = `swap_stub_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 16)}`;
      const existing = stubActions.get(id);
      if (existing) {
        return existing;
      }
      const execution: SwapExecution = {
        ref: { provider: PROVIDER, id },
        status: MovementStatus.Pending,
        fromAmount: input.quote.fromAmount,
        toAmount: null,
        txHash: null,
        failureReason: null,
        providerStatus: 'pending',
      };
      stubActions.set(id, execution);
      return execution;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletRef.id)}/swap`,
      idempotencyKey: input.idempotencyKey,
      body: withUserAuthorization({ ...decoded.params }, input.authorization),
      schema: swapActionSchema,
    });
    return mapExecution(raw, decoded.from, decoded.to);
  }

  async getSwap(ref: ProviderRef): Promise<SwapExecution> {
    if (this.stubMode) {
      const existing = stubActions.get(ref.id);
      if (!existing) {
        throw new AdapterError('Swap action was not found', PROVIDER, 'not_found', 404);
      }
      return existing;
    }
    throw new AdapterError(
      'getSwap requires the wallet id; use getSwapForWallet',
      PROVIDER,
      'wallet_required',
      400,
    );
  }

  async getSwapForWallet(walletId: string, actionId: string): Promise<SwapExecution | null> {
    if (this.stubMode) {
      return stubActions.get(actionId) ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodePrivyPath(walletId)}/actions/${encodePrivyPath(actionId)}`,
        schema: swapActionSchema,
      });
      const from = resolveDefiAsset({
        asset: raw.input_token === NATIVE_ADDRESS ? 'ETH' : (raw.input_token ?? 'USDC'),
        chain: raw.caip2 ?? 'eip155:8453',
      });
      const to = resolveDefiAsset({
        asset: raw.output_token === NATIVE_ADDRESS ? 'ETH' : (raw.output_token ?? 'USDC'),
        chain: raw.destination_caip2 ?? raw.caip2 ?? from.chain,
      });
      return mapExecution(raw, from, to);
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  parseWebhook(payload: unknown): PrivyDefiWebhookEvent | null {
    const event = parseDefiWebhook(payload);
    return event?.kind === 'swap' ? event : null;
  }
}

let instance: PrivySwapAdapter | null = null;

export function getPrivySwapAdapter(): PrivySwapAdapter {
  if (!instance) {
    instance = new PrivySwapAdapter();
  }
  return instance;
}

export function resetPrivySwapAdapter(): void {
  instance = null;
  stubQuotes.clear();
  stubActions.clear();
}

export function stubSettleSwap(actionId: string, status: 'succeeded' | 'rejected' | 'failed'): void {
  const existing = stubActions.get(actionId);
  if (!existing) {
    return;
  }
  stubActions.set(actionId, {
    ...existing,
    status: mapDefiActionStatus(status).status,
    providerStatus: status,
    toAmount: status === 'succeeded' ? existing.fromAmount : existing.toAmount,
    failureReason: status === 'succeeded' ? null : status,
  });
}

export function authorizeSwap(body: Record<string, unknown>, authorization: UserAuthorization): Record<string, unknown> {
  return withUserAuthorization(body, authorization);
}
