import { z } from 'zod';

import { AccountAccessRole, AccountType } from '../types/index.js';

export const createAccountSchema = z.object({
  owner_user_id: z.string().uuid(),
  type: z.nativeEnum(AccountType),
  display_name: z.string().min(1).max(255),
});

export const accountIdParamsSchema = z.object({
  accountId: z.string().uuid(),
});

export const grantAccessSchema = z.object({
  user_id: z.string().uuid(),
  role: z.nativeEnum(AccountAccessRole),
});

export const revokeAccessParamsSchema = z.object({
  accountId: z.string().uuid(),
  userId: z.string().uuid(),
});

export const switchSessionAccountSchema = z.object({
  account_id: z.string().uuid(),
});
