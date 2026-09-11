import { z } from 'zod';

const decimalAmount = z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a plain decimal string');
const assetSymbol = z.string().trim().min(2).max(64);
const caip2 = z.string().regex(/^eip155:\d+$/, 'Must be a CAIP-2 EVM chain id');

export const quoteSwapSchema = z.object({
  from_asset: assetSymbol,
  from_chain: caip2.optional(),
  to_asset: assetSymbol,
  to_chain: caip2.optional(),
  amount: decimalAmount,
  amount_side: z.enum(['from', 'to']).default('from'),
  slippage_bps: z.number().int().min(1).max(10_000),
});

export const executeSwapSchema = z.object({
  quote_id: z.string().uuid(),
  user_token: z.string().min(16),
  idempotency_key: z.string().min(8).max(128),
});

export const quoteWalletTransferSchema = z.object({
  amount: decimalAmount,
  asset: assetSymbol,
  chain: caip2.optional(),
  to_address: z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Must be a 20-byte EVM address'),
  destination_chain: caip2.optional(),
  destination_asset: assetSymbol.optional(),
  amount_type: z.enum(['exact_input', 'exact_output']).default('exact_input'),
  slippage_bps: z.number().int().min(0).max(10_000).optional(),
});

export const executeWalletTransferSchema = z.object({
  quote_id: z.string().uuid().optional(),
  amount: decimalAmount.optional(),
  asset: assetSymbol.optional(),
  chain: caip2.optional(),
  to_address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional(),
  user_token: z.string().min(16),
  idempotency_key: z.string().min(8).max(128),
});

export const earnActionSchema = z.object({
  vault_id: z.string().min(1).max(128),
  amount: decimalAmount,
  user_token: z.string().min(16),
  idempotency_key: z.string().min(8).max(128),
});

export const earnClaimSchema = z.object({
  vault_id: z.string().min(1).max(128),
  user_token: z.string().min(16),
  idempotency_key: z.string().min(8).max(128),
});

export const defiActionParamsSchema = z.object({
  accountId: z.string().uuid(),
  actionId: z.string().uuid(),
});

export const earnVaultParamsSchema = z.object({
  accountId: z.string().uuid(),
  vaultId: z.string().min(1).max(128),
});
