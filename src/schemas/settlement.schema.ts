import { z } from 'zod';

export const onRampSettlementModeSchema = z.enum(['straight_through', 'privy_then_forward']);

export const settlementBodySchema = z.object({
  on_ramp_mode: onRampSettlementModeSchema.optional(),
  destination_address: z.string().min(1).max(42),
  destination_memo: z.string().max(128).nullable().optional(),
});

export const bindSettlementSchema = settlementBodySchema;
