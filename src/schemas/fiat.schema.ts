import { z } from 'zod';

const RAILS = [
  'us_ach',
  'us_wire',
  'sepa',
  'gbp_faster_payments',
  'swift',
  'pix',
] as const;

export const ensureDepositAccountSchema = z.object({
  currency: z.string().trim().min(3).max(3).optional(),
});

export const registerPayoutAccountSchema = z.object({
  rail: z.enum(RAILS),
  currency: z.string().trim().min(3).max(3),
  country: z.string().trim().length(3),
  account_holder_name: z.string().trim().min(1).max(200),
  bank_name: z.string().trim().min(1).max(200).optional(),
  details: z.record(z.string().min(1)),
  address: z
    .object({
      street_line_1: z.string().min(1).max(200),
      street_line_2: z.string().max(200).optional(),
      city: z.string().min(1).max(100),
      state: z.string().max(100).optional(),
      postal_code: z.string().max(20).optional(),
      country: z.string().length(3),
    })
    .optional(),
  idempotency_key: z.string().min(8).max(128).optional(),
});

export const createPayoutSchema = z.object({
  payout_account_id: z.string().uuid(),
  amount: z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a plain decimal string'),
  asset: z.string().trim().min(3).max(16).optional(),
  user_token: z.string().min(16),
  idempotency_key: z.string().min(8).max(128),
});

export const payoutActionParamsSchema = z.object({
  accountId: z.string().uuid(),
  actionId: z.string().uuid(),
});
