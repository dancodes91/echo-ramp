import { z } from 'zod';

import { BankLinkProvider } from '../types/index.js';

export const initiateBankLinkSchema = z.object({
  provider: z.nativeEnum(BankLinkProvider).optional().default(BankLinkProvider.PlaidUs),
});

export const completeBankLinkParamsSchema = z.object({
  linkId: z.string().uuid(),
});

export const completeBankLinkSchema = z.object({
  public_token: z.string().min(1),
  account_id: z.string().optional(),
});
