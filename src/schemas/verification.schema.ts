import { z } from 'zod';

export const verificationActionSchema = z.object({
  email: z.string().email().optional(),
  business_name: z.string().min(1).max(200).optional(),
  redirect_uri: z.string().url().optional(),
  endorsements: z.array(z.string().min(1).max(64)).max(8).optional(),
});
