import { z } from 'zod';

const decimalAmount = z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a plain decimal string');

export const onrampQuoteSchema = z.object({
  fiat_currency: z.string().trim().min(3).max(3),
  amount: decimalAmount,
  method: z.enum(['momo', 'bank', 'opay']).optional(),
  country_code: z.string().trim().length(2).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
});

export const offrampQuoteSchema = z.object({
  fiat_currency: z.string().trim().min(3).max(3),
  amount: decimalAmount,
  method: z.enum(['momo', 'bank', 'paybill', 'till']).optional(),
  country_code: z.string().trim().length(2).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
});

export const onrampOrderSchema = z.object({
  quote_id: z.string().uuid(),
  idempotency_key: z.string().uuid(),
  charge_details: z
    .object({
      phone_number: z.string().trim().min(8).max(20).optional(),
      momo_operator_id: z.string().trim().min(1).max(64).optional(),
      email: z.string().email().optional(),
      success_redirect_url: z.string().url().optional(),
      failure_redirect_url: z.string().url().optional(),
    })
    .optional(),
});

export const offrampOrderSchema = z.object({
  quote_id: z.string().uuid(),
  idempotency_key: z.string().uuid(),
  payout_method: z.object({
    account_name: z.string().trim().min(1).max(200),
    account_number: z.string().trim().min(4).max(64),
    code: z.string().trim().min(1).max(64).optional(),
    business_number: z.string().trim().min(1).max(64).optional(),
  }),
});

export const railOrderParamsSchema = z.object({
  accountId: z.string().uuid(),
  orderId: z.string().uuid(),
});

export const honeycoinBanksQuerySchema = z.object({
  country: z.string().trim().length(2).default('KE'),
});

export const honeycoinMomoQuerySchema = z.object({
  currency: z.string().trim().min(3).max(3).optional(),
});

export const honeycoinUptimeQuerySchema = z.object({
  currency: z.string().trim().min(3).max(3).optional(),
});

export const honeycoinResolveSchema = z.object({
  account_number: z.string().trim().min(4).max(64),
  currency: z.string().trim().min(3).max(3),
  method: z.enum(['bank', 'momo', 'paybill', 'till', 'nuban', 'iban']),
  bank_code: z.string().trim().min(1).max(64).optional(),
  momo_operator: z.string().trim().min(1).max(64).optional(),
});

export const honeycoinRateQuerySchema = z.object({
  from: z.string().trim().min(3).max(8),
  to: z.string().trim().min(3).max(8),
  amount: decimalAmount.optional(),
});
