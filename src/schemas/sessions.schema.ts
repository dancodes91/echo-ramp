import { z } from 'zod';

import { SessionDirection } from '../types/index.js';
import { amountStringSchema } from './common.schema.js';
import { settlementBodySchema } from './settlement.schema.js';

export const createSessionSchema = z.object({
  integrator_user_id: z.string().min(1).max(255),
  direction: z.nativeEnum(SessionDirection),
  source_asset: z.string().min(1).max(10),
  target_asset: z.string().min(1).max(10),
  amount: amountStringSchema.optional(),
  currency: z.string().length(3).optional(),
  corridor: z.string().min(2).max(2).optional(),
  metadata: z.record(z.unknown()).optional(),
  idempotency_key: z.string().uuid().optional(),
  account_id: z.string().uuid().optional(),
  settlement: settlementBodySchema.optional(),
});

export const sessionIdParamsSchema = z.object({
  sessionId: z.string().uuid(),
});

/** Bind a Privy DID to the integrator session user. Session JWT stays Echo auth. */
export const privyLinkSchema = z.object({
  privy_access_token: z.string().min(16).max(8192),
});
