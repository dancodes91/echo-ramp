import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid(),
});

export const amountStringSchema = z
  .string()
  .regex(/^\d+(\.\d{1,8})?$/, 'Amount must be a positive decimal string');
