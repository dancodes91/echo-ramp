import { z } from 'zod';

const usdAmount = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a USD decimal');

export const businessPaymentCreateSchema = z.object({
  recipient_account_id: z.string().uuid(),
  sender_wallet_ref: z.string().min(1).max(255).optional(),
  amount: usdAmount,
  description: z.string().max(140).optional().default(''),
});

export const escrowCreateSchema = z.object({
  recipient_account_id: z.string().uuid(),
  initiator: z.enum(['payer', 'recipient']),
  wallet_ref: z.string().min(1).max(255).optional(),
  amount: usdAmount,
  description: z.string().max(140).optional().default(''),
  trade_ref: z.string().min(1).max(255).nullable().optional(),
  milestone_ref: z.string().min(1).max(255).nullable().optional(),
});

export const escrowParamsSchema = z.object({
  accountId: z.string().uuid(),
  escrowId: z.string().uuid(),
});

export const escrowAcceptSchema = z.object({
  wallet_ref: z.string().min(1).max(255).optional(),
});

export const businessListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const n3xtLinkSchema = z.object({
  credentialAlias: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, 'Credential alias is not valid'),
});
