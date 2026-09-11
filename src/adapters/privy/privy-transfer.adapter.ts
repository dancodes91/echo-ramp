/**
 * Privy wallet transfers, including native bridging and same-peg stablecoin
 * conversion. Same-chain same-asset sends do not need a quote.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { isStubMode } from '../../lib/adapter-mode.js';
import { formatMoney, type Money } from '../../domain/money.js';
import { MovementStatus } from '../../types/index.js';
import type { ProviderRef, UserAuthorization } from '../contracts/common.js';
import { AdapterError } from '../adapter.types.js';
import { getPrivyClient, withUserAuthorization, type PrivyClient } from './privy.client.js';
import {
  developerFeeConfiguration,
  encodePrivyPath,
  fromTransferChainCode,
  mapDefiActionStatus,
  moneyFromTransferDecimal,
  parseDefiWebhook,
  PROVIDER,
  resolveDefiAsset,
  toPrivyDecimalAmount,
  toTransferChainCode,
  type DefiAsset,
  type PrivyAmountType,
  type PrivyDefiWebhookEvent,
} from './privy-defi-map.js';

const feeItemSchema = z
  .object({
    type: z.string(),
    amount: z.string(),
    recipient: z.string().optional(),
  })
  .passthrough();

const transferQuoteSchema = z.object({
  amount_type: z.enum(['exact_input', 'exact_output']).optional(),
  // Privy omits this on exact_input examples; fall back to the requested amount.
  estimated_input_amount: z.string().min(1).optional(),
  estimated_output_amount: z.string().min(1),
  expires_at: z.number().optional(),
  estimated_fees: z.array(feeItemSchema).optional(),
  source: z.record(z.unknown()).optional(),
  destination: z.record(z.unknown()).optional(),
});

const transferActionSchema = z
  .object({
    id: z.string().min(1),
    status: z.string().min(1),
    wallet_id: z.string().optional(),
    type: z.string().optional(),
    source_asset: z.string().optional(),
    source_asset_address: z.string().optional(),
    source_amount: z.string().optional(),
    source_chain: z.string().optional(),
    destination_address: z.string().optional(),
    destination_asset: z.string().optional(),
    destination_chain: z.string().optional(),
    destination_amount: z.string().optional(),
    failure_reason: z.union([z.string(), z.object({ message: z.string() }).passthrough()]).optional(),
  })
  .passthrough();

export interface TransferQuoteInput {
  readonly walletId: string;
  readonly from: DefiAsset;
  readonly to: DefiAsset;
  readonly amount: Money;
  readonly destinationAddress: string;
  readonly amountType: PrivyAmountType;
  readonly slippageBps?: number;
}

export interface TransferQuote {
  readonly ref: ProviderRef;
  readonly fromAmount: Money;
  readonly toAmount: Money;
  readonly expiresAt: Date | null;
  readonly feeUsd: string | null;
  readonly providerToken: string;
}

export interface TransferExecuteInput {
  readonly walletId: string;
  readonly from: DefiAsset;
  readonly to: DefiAsset;
  readonly amount: Money;
  readonly destinationAddress: string;
  readonly amountType: PrivyAmountType;
  readonly slippageBps?: number;
  readonly authorization: UserAuthorization;
  readonly idempotencyKey: string;
}

export interface TransferExecution {
  readonly ref: ProviderRef;
  readonly status: MovementStatus;
  readonly fromAmount: Money | null;
  readonly toAmount: Money | null;
  readonly destinationAddress: string | null;
  readonly failureReason: string | null;
  readonly providerStatus: string;
  readonly retryable: boolean;
}

export function isCrossChainOrAsset(from: DefiAsset, to: DefiAsset): boolean {
  return from.chain !== to.chain || from.symbol !== to.symbol;
}

function quoteId(input: TransferQuoteInput): string {
  return createHash('sha256')
    .update(
      [
        input.walletId,
        input.from.chain,
        input.from.symbol,
        input.to.chain,
        input.to.symbol,
        input.destinationAddress,
        formatMoney(input.amount),
        input.amountType,
      ].join('|'),
    )
    .digest('hex')
    .slice(0, 24);
}

function executeBody(input: TransferExecuteInput): Record<string, unknown> {
  const cross = isCrossChainOrAsset(input.from, input.to);
  const fee = cross ? developerFeeConfiguration() : null;
  const source: Record<string, unknown> = {
    chain: toTransferChainCode(input.from.chain),
    amount: toPrivyDecimalAmount(input.amount),
  };
  if (input.from.namedAsset) {
    source.asset = input.from.namedAsset;
  } else {
    source.asset_address = input.from.assetAddress;
  }
  const destination: Record<string, unknown> = {
    address: input.destinationAddress,
  };
  if (input.to.chain !== input.from.chain) {
    destination.chain = toTransferChainCode(input.to.chain);
  }
  if (input.to.symbol !== input.from.symbol && input.to.namedAsset) {
    destination.asset = input.to.namedAsset;
  }
  return {
    source,
    destination,
    amount: toPrivyDecimalAmount(input.amount),
    amount_type: input.amountType,
    ...(cross && input.slippageBps !== undefined ? { slippage_bps: input.slippageBps } : {}),
    ...(fee ? { fee_configuration: fee } : {}),
  };
}

function quoteBody(input: TransferQuoteInput): Record<string, unknown> {
  if (!input.from.namedAsset) {
    throw new AdapterError(
      'Cross-chain transfers require a well-known source asset',
      PROVIDER,
      'named_asset_required',
      422,
    );
  }
  const crossChain = input.to.chain !== input.from.chain;
  const fee = crossChain ? developerFeeConfiguration() : null;
  return {
    amount: toPrivyDecimalAmount(input.amount),
    amount_type: input.amountType,
    source: {
      asset: input.from.namedAsset,
      chain: toTransferChainCode(input.from.chain),
    },
    destination: {
      address: input.destinationAddress,
      ...(crossChain ? { chain: toTransferChainCode(input.to.chain) } : {}),
      ...(input.to.symbol !== input.from.symbol && input.to.namedAsset
        ? { asset: input.to.namedAsset }
        : {}),
    },
    ...(fee ? { fee_configuration: fee } : {}),
  };
}

function failureOf(raw: z.infer<typeof transferActionSchema>): string | null {
  if (typeof raw.failure_reason === 'string') {
    return raw.failure_reason;
  }
  if (raw.failure_reason && typeof raw.failure_reason === 'object') {
    return raw.failure_reason.message;
  }
  return null;
}

const stubQuotes = new Map<string, TransferQuote>();
const stubActions = new Map<string, TransferExecution>();

export class PrivyTransferAdapter {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async quoteTransfer(input: TransferQuoteInput): Promise<TransferQuote> {
    if (!isCrossChainOrAsset(input.from, input.to)) {
      throw new AdapterError(
        'Same-chain same-asset transfers do not use a quote',
        PROVIDER,
        'quote_not_required',
        422,
      );
    }
    if (this.stubMode) {
      const id = `xferq_stub_${quoteId(input)}`;
      const quote: TransferQuote = {
        ref: { provider: PROVIDER, id },
        fromAmount: input.amountType === 'exact_input' ? input.amount : input.amount,
        toAmount:
          input.amountType === 'exact_output'
            ? input.amount
            : resolveDefiAsset({ asset: input.to.symbol, chain: input.to.chain })
              ? input.amount
              : input.amount,
        expiresAt: new Date(Date.now() + 60_000),
        feeUsd: '0.50',
        providerToken: JSON.stringify({
          from: input.from,
          to: input.to,
          amount: formatMoney(input.amount),
          destinationAddress: input.destinationAddress,
          amountType: input.amountType,
          slippageBps: input.slippageBps ?? null,
        }),
      };
      // Cross-chain stub: recipient gets the same units of the destination asset.
      stubQuotes.set(id, {
        ...quote,
        toAmount: {
          base: input.amount.base,
          decimals: input.to.decimals,
          asset: input.to.symbol,
        },
        fromAmount: {
          base: input.amount.base,
          decimals: input.from.decimals,
          asset: input.from.symbol,
        },
      });
      return stubQuotes.get(id)!;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletId)}/transfer/quote`,
      body: quoteBody(input),
      schema: transferQuoteSchema,
    });
    const quotedInput =
      raw.estimated_input_amount ??
      (input.amountType === 'exact_input' ? toPrivyDecimalAmount(input.amount) : null);
    const fromAmount = moneyFromTransferDecimal(quotedInput, input.from.symbol, input.from.chain);
    const toAmount = moneyFromTransferDecimal(raw.estimated_output_amount, input.to.symbol, input.to.chain);
    if (!fromAmount || !toAmount) {
      throw new AdapterError('Privy transfer quote omitted amounts', PROVIDER, 'schema_mismatch', 502);
    }
    return {
      ref: { provider: PROVIDER, id: `xferq_${quoteId(input)}` },
      fromAmount,
      toAmount,
      expiresAt: raw.expires_at ? new Date(raw.expires_at * 1000) : null,
      feeUsd: raw.estimated_fees?.[0] && typeof raw.estimated_fees[0].amount === 'string'
        ? raw.estimated_fees[0].amount
        : null,
      providerToken: JSON.stringify({
        from: input.from,
        to: input.to,
        amount: formatMoney(input.amount),
        destinationAddress: input.destinationAddress,
        amountType: input.amountType,
        slippageBps: input.slippageBps ?? null,
      }),
    };
  }

  async executeTransfer(input: TransferExecuteInput): Promise<TransferExecution> {
    if (this.stubMode) {
      const id = `xfer_stub_${createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 16)}`;
      const existing = stubActions.get(id);
      if (existing) {
        return existing;
      }
      const execution: TransferExecution = {
        ref: { provider: PROVIDER, id },
        status: MovementStatus.Pending,
        fromAmount: input.amount,
        toAmount: null,
        destinationAddress: input.destinationAddress,
        failureReason: null,
        providerStatus: 'pending',
        retryable: false,
      };
      stubActions.set(id, execution);
      return execution;
    }

    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletId)}/transfer`,
      idempotencyKey: input.idempotencyKey,
      body: withUserAuthorization(executeBody(input), input.authorization),
      schema: transferActionSchema,
    });
    return this.mapExecution(raw, input.from, input.to);
  }

  async getTransfer(walletId: string, actionId: string): Promise<TransferExecution | null> {
    if (this.stubMode) {
      return stubActions.get(actionId) ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodePrivyPath(walletId)}/actions/${encodePrivyPath(actionId)}`,
        schema: transferActionSchema,
      });
      const fromChain = fromTransferChainCode(raw.source_chain) ?? 'eip155:8453';
      const toChain = fromTransferChainCode(raw.destination_chain) ?? fromChain;
      const from = resolveDefiAsset({
        asset: raw.source_asset ?? raw.source_asset_address ?? 'USDC',
        chain: fromChain,
      });
      const to = resolveDefiAsset({
        asset: raw.destination_asset ?? raw.source_asset ?? from.symbol,
        chain: toChain,
      });
      return this.mapExecution(raw, from, to);
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  parseWebhook(payload: unknown): PrivyDefiWebhookEvent | null {
    const event = parseDefiWebhook(payload);
    return event?.kind === 'transfer' ? event : null;
  }

  private mapExecution(
    raw: z.infer<typeof transferActionSchema>,
    from: DefiAsset,
    to: DefiAsset,
  ): TransferExecution {
    const mapped = mapDefiActionStatus(raw.status);
    const fromChain = from.chain;
    const toChain = to.chain;
    return {
      ref: { provider: PROVIDER, id: raw.id },
      status: mapped.status,
      fromAmount: moneyFromTransferDecimal(raw.source_amount, raw.source_asset ?? from.symbol, fromChain),
      toAmount: moneyFromTransferDecimal(
        raw.destination_amount,
        raw.destination_asset ?? raw.source_asset ?? to.symbol,
        toChain,
      ),
      destinationAddress: raw.destination_address ?? null,
      failureReason: failureOf(raw),
      providerStatus: raw.status,
      retryable: raw.status === 'rejected',
    };
  }
}

let instance: PrivyTransferAdapter | null = null;

export function getPrivyTransferAdapter(): PrivyTransferAdapter {
  if (!instance) {
    instance = new PrivyTransferAdapter();
  }
  return instance;
}

export function resetPrivyTransferAdapter(): void {
  instance = null;
  stubQuotes.clear();
  stubActions.clear();
}

export function stubSettleTransfer(actionId: string, status: 'succeeded' | 'rejected' | 'failed'): void {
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
    retryable: status === 'rejected',
  });
}
