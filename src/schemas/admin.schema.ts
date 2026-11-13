import { z } from 'zod';

import { MovementStatus } from '../types/index.js';

export const adminListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const adminRailOrderQuerySchema = adminListQuerySchema.extend({
  provider: z.string().min(1).optional(),
  status: z.nativeEnum(MovementStatus).optional(),
});

export const adminReconcileBodySchema = z.object({
  confirm: z.literal(true),
});

export const adminRailOrderParamsSchema = z.object({
  id: z.string().uuid(),
});

export const adminIntegratorCreateSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export const adminIntegratorParamsSchema = z.object({
  id: z.string().uuid(),
});

const operatorReason = z.string().trim().min(1).max(500);

export const adminAccountActivateSchema = z.object({
  confirm: z.literal(true),
  reason: operatorReason.optional(),
});

export const adminAccountSuspendSchema = z.object({
  confirm: z.literal(true),
  reason: operatorReason,
});
