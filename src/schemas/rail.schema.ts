import { z } from 'zod';

const decimalAmount = z.string().regex(/^\d+(\.\d+)?$/, 'Amount must be a plain decimal string');

const railProviderId = z.enum(['honeycoin', 'avenia', 'onmeta']);

export const onrampQuoteSchema = z.object({
  fiat_currency: z.string().trim().min(3).max(3),
  amount: decimalAmount,
  method: z.enum(['momo', 'bank', 'opay']).optional(),
  country_code: z.string().trim().length(2).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
  /** Required on `/rails/quote`. Legacy `/onramp/quote` still defaults to Honeycoin. */
  provider: railProviderId.optional(),
});

export const offrampQuoteSchema = z.object({
  fiat_currency: z.string().trim().min(3).max(3),
  amount: decimalAmount,
  method: z.enum(['momo', 'bank', 'paybill', 'till']).optional(),
  country_code: z.string().trim().length(2).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
  provider: railProviderId.optional(),
});

export const railQuoteSchema = z.object({
  provider: railProviderId,
  direction: z.enum(['onramp', 'offramp']),
  amount: decimalAmount,
  fiat_currency: z.string().trim().min(3).max(8).optional(),
  method: z.string().trim().min(1).max(32).optional(),
  country_code: z.string().trim().length(2).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
});

export const railPickerQuerySchema = z.object({
  direction: z.enum(['onramp', 'offramp']),
  amount: decimalAmount.optional(),
  fiat_currency: z.string().trim().min(3).max(8).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
});

export const railOrderCreateSchema = z.object({
  quote_id: z.string().uuid(),
  idempotency_key: z.string().uuid(),
});

export const connectionOpenSchema = z.object({
  provider: z.string().trim().min(2).max(32),
  capability: z.enum(['wallet', 'kyc', 'fiat_in', 'fiat_out', 'bank_account', 'swap', 'earn']),
  email: z.string().trim().email().max(254).optional(),
  redirect_url: z.string().url().optional(),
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

export const aveniaQuoteSchema = z.object({
  direction: z.enum(['onramp', 'offramp']),
  amount: decimalAmount,
  asset: z.string().trim().min(3).max(16).optional(),
});

export const aveniaOrderSchema = z.object({
  quote_id: z.string().uuid(),
  idempotency_key: z.string().uuid(),
  pix_key: z.string().trim().min(1).max(128).optional(),
  pix_message: z.string().trim().min(1).max(140).optional(),
  pix_destination: z
    .object({
      pix_key: z.string().trim().min(1).max(128).optional(),
      pix_message: z.string().trim().min(1).max(140).optional(),
      user_name: z.string().trim().min(1).max(200).optional(),
      bank_code: z.string().trim().min(1).max(64).optional(),
      branch_code: z.string().trim().min(1).max(64).optional(),
      account_number: z.string().trim().min(1).max(64).optional(),
      account_type: z.string().trim().min(1).max(32).optional(),
      tax_id: z.string().trim().min(1).max(32).optional(),
    })
    .optional(),
  permit: z
    .object({
      r: z.string().regex(/^0x[a-fA-F0-9]+$/),
      s: z.string().regex(/^0x[a-fA-F0-9]+$/),
      v: z.number().int(),
      nonce: z.number().int().min(0),
      deadline: z.number().int().min(1),
    })
    .optional(),
});

export const aveniaKycStartSchema = z.object({
  redirect_url: z.string().url().optional(),
});

export const aveniaKycImportSchema = z.object({
  import_token: z.string().trim().min(1).max(2048),
});

export const aveniaPixInfoQuerySchema = z.object({
  pix_key: z.string().trim().min(1).max(512),
  decode: z.enum(['true', 'false']).optional(),
});

export const onmetaKycStartSchema = z.object({
  email: z.string().trim().email().max(254).optional(),
  redirect_url: z.string().url().optional(),
});

export const onmetaQuoteSchema = z.object({
  direction: z.enum(['onramp', 'offramp']),
  amount: decimalAmount,
  method: z.enum(['INR_UPI', 'INR_IMPS', 'UPI', 'IMPS', 'BANK']).optional(),
  asset: z.string().trim().min(3).max(16).optional(),
});

const onmetaBankDetailsSchema = z.object({
  account_number: z.string().trim().min(6).max(32),
  ifsc: z.string().trim().min(4).max(16),
  account_name: z.string().trim().min(1).max(200).optional(),
});

const onmetaUpiSchema = z.object({
  upi_id: z.string().trim().min(5).max(128).regex(/^\S+@\S+$/, 'UPI ID must look like handle@psp'),
  name: z.string().trim().min(1).max(200).optional(),
});

export const onmetaOrderSchema = z.object({
  quote_id: z.string().uuid(),
  idempotency_key: z.string().uuid(),
  payment_mode: z.enum(['INR_UPI', 'INR_IMPS']).optional(),
  bank_details: onmetaBankDetailsSchema.optional(),
  upi: onmetaUpiSchema.optional(),
});

export const onmetaUtrSchema = z.object({
  utr: z.string().trim().min(6).max(64),
});

export const onmetaTxHashSchema = z.object({
  tx_hash: z.string().trim().regex(/^0x[a-fA-F0-9]{64}$/, 'Transaction hash must be a 32-byte hex string'),
});

export const onmetaBankLinkSchema = onmetaBankDetailsSchema;

export const onmetaUpiLinkSchema = onmetaUpiSchema;
