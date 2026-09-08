import { z } from 'zod';

export const walletProviderSchema = z.enum(['palisade', 'privy']);

export const registerWalletSchema = z.object({
  address: z.string().min(2).max(255),
  chain: z.string().min(2).max(50).default('XRPL'),
  tag: z.string().max(20).optional(),
  label: z.string().max(100).optional(),
  asset: z.string().min(2).max(10).optional(),
  provider: walletProviderSchema.optional(),
  external_wallet_id: z.string().min(1).max(255).optional(),
});

export const recordEvmTransferSchema = z.object({
  wallet_id: z.string().uuid(),
  tx_hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  to_address: z.string().min(2).max(255),
  amount: z.string().min(1).max(78),
  chain: z.string().min(2).max(50),
  asset: z.string().min(2).max(10).optional(),
});
