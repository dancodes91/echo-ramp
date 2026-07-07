import { z } from 'zod';

export const registerWalletSchema = z.object({
  address: z.string().min(25).max(35),
  chain: z.string().min(2).max(50).default('XRPL'),
  tag: z.string().max(20).optional(),
  label: z.string().max(100).optional(),
  asset: z.string().min(2).max(10).optional(),
});
