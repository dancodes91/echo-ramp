import { z } from 'zod';

import { amountStringSchema } from './common.schema.js';

export const requestQuoteSchema = z.object({
  pair: z.string().min(3).max(20).optional(),
  fiat_amount: amountStringSchema.optional(),
});

export const acceptQuoteParamsSchema = z.object({
  quoteId: z.string().uuid(),
});

export const acceptQuoteBodySchema = z.object({
  wallet_id: z.string().uuid().optional(),
  bank_link_id: z.string().uuid().optional(),
});
