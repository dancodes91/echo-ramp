import { z } from 'zod';

export const submitOrderSchema = z.object({
  quote_id: z.string().uuid(),
});

export const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

export const bankPayoutSchema = z.object({
  bank_link_id: z.string().uuid().optional(),
});

export const confirmSendSchema = z.object({
  tx_hash: z.string().min(8).max(255),
});
