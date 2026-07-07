import { z } from 'zod';

export const lookupUserSchema = z.object({
  integrator_user_id: z.string().min(1).max(255),
});

export const userIdParamsSchema = z.object({
  userId: z.string().uuid(),
});
