import { z } from 'zod';

import { amountStringSchema } from './common.schema.js';

export const initiateTransferSchema = z.object({
  source_wallet_id: z.string().uuid(),
  destination_wallet_id: z.string().uuid(),
  amount: amountStringSchema,
  idempotency_key: z.string().min(1).max(255).optional(),
});

export const transferIdParamsSchema = z.object({
  transferId: z.string().uuid(),
});

export const accountTransferParamsSchema = z.object({
  accountId: z.string().uuid(),
  transferId: z.string().uuid(),
});

export const confirmTransferSchema = z.object({
  tx_hash: z.string().min(8).max(255),
});
