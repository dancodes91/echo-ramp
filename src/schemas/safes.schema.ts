import { z } from 'zod';

const evmAddress = z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Expected an EVM address');
const txHash = z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Expected a transaction hash');
const cents = z.string().regex(/^\d{1,60}$/, 'Amount must be an integer number of cents');

export const createSafeSchema = z.object({
  kind: z.enum(['treasury', 'trade']),
  owners: z.array(evmAddress).min(2).max(20),
  threshold: z.number().int().min(2).max(20),
});

export const accountSafeParamsSchema = z.object({
  accountId: z.string().uuid(),
  safeId: z.string().uuid(),
});

export const proposalParamsSchema = accountSafeParamsSchema.extend({
  proposalId: z.string().uuid(),
});

export const safeIdParamsSchema = z.object({
  safeId: z.string().uuid(),
});

export const viewChallengeQuerySchema = z.object({
  address: evmAddress,
});

export const deploymentHashSchema = z.object({
  tx_hash: txHash,
});

export const safeProposalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('transfer'),
    recipient: evmAddress,
    amount_cents: cents,
  }),
  z.object({
    kind: z.literal('funding'),
    recipient: evmAddress,
    amount_cents: cents,
  }),
  z.object({
    kind: z.literal('release'),
    recipient: evmAddress,
    amount_cents: cents,
    exporter_treasury: evmAddress,
  }),
  z.object({
    kind: z.literal('refund'),
    recipient: evmAddress,
    amount_cents: cents,
    importer_treasury: evmAddress,
  }),
  z.object({
    kind: z.literal('nonce_replacement'),
  }),
]);

export const safeSignatureSchema = z.object({
  signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/, 'Expected a 65-byte signature'),
  publish: z.boolean().optional(),
});

export const executionHashSchema = z.object({
  tx_hash: txHash,
});

export const reconcileProposalSchema = z.object({
  tx_hash: txHash.optional(),
});

export const invalidateProposalSchema = z.object({
  confirm: z.literal(true),
});

export const ownerProofSchema = z.object({
  address: evmAddress,
  challenge: z.string().min(20).max(500),
  view_signature: z.string().min(1).max(2_000),
});

export const ownerProposalSchema = ownerProofSchema.extend({
  proposal_id: z.string().uuid(),
});

export const ownerSignatureSchema = ownerProposalSchema.extend({
  safe_signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/),
  publish: z.boolean().optional(),
});

export const ownerExecutionSchema = ownerProposalSchema.extend({
  tx_hash: txHash,
});
