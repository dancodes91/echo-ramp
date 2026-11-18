import { z } from 'zod';

const cents = z.string().regex(/^\d{1,60}$/, 'Amount must be an integer number of cents');
const access = z.enum(['view_message', 'view_message_attach']);

export const createWorkspaceSchema = z.object({
  account_id: z.string().uuid(),
  counterparty_account_id: z.string().uuid().nullable().optional(),
  counterparty_email: z.string().email().nullable().optional(),
});

export const workspaceParamsSchema = z.object({
  workspaceId: z.string().uuid(),
});

export const invitationTokenParamsSchema = z.object({
  token: z.string().min(20).max(200),
});

export const acceptInvitationSchema = z.object({
  account_id: z.string().uuid().nullable().optional(),
});

export const workspaceMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export const createTradeSchema = z.object({
  role: z.enum(['importer', 'exporter']),
  goods: z.string().trim().min(1).max(240),
  usd_cents: cents,
  reference: z.string().trim().min(1).max(80),
  reviewer_name: z.string().trim().min(1).max(80),
  funding_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  performance_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  milestones: z.array(z.object({
    title: z.string().trim().min(1).max(80),
    usd_cents: cents,
    evidence_kind: z.string().trim().min(1).max(40),
  })).min(1).max(4),
  participants: z.array(z.object({
    user_id: z.string().uuid().nullable().optional(),
    email: z.string().email().nullable().optional(),
    name: z.string().trim().min(1).max(80),
    organization: z.string().trim().min(1).max(80),
    access,
  })).max(20).optional(),
});

export const tradeParamsSchema = z.object({
  tradeId: z.string().uuid(),
});

export const addParticipantSchema = z.object({
  user_id: z.string().uuid().nullable().optional(),
  email: z.string().email().nullable().optional(),
  name: z.string().trim().min(1).max(80),
  organization: z.string().trim().min(1).max(80),
  access,
}).refine((value) => Boolean(value.user_id || value.email), { message: 'A guest needs a person or an email' });

export const tradeMessageSchema = workspaceMessageSchema;

export const tradeSignatureSchema = z.object({
  terms_version_id: z.string().uuid(),
});

export const termsRevisionSchema = z.object({
  note: z.string().trim().min(1).max(500),
  goods: z.string().trim().min(1).max(240),
  usd_cents: cents,
  reviewer_name: z.string().trim().min(1).max(80),
  funding_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  performance_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  milestones: z.array(z.object({
    title: z.string().trim().min(1).max(80),
    usd_cents: cents,
    evidence_kind: z.string().trim().min(1).max(40),
    dispute_window_days: z.union([z.literal(7), z.literal(14)]).optional(),
  })).min(1).max(4),
});

export const fundingRecordSchema = z.object({
  amount_cents: cents,
});

export const rampRecordSchema = fundingRecordSchema;

export const safeSignerSchema = z.object({
  owners: z.array(z.string().trim().min(1)).length(3),
});

export const invitationIdParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export const associateBusinessSchema = z.object({
  account_id: z.string().uuid(),
});

export const settlementProposalSchema = z.object({
  kind: z.enum(['funding', 'release', 'refund']),
  milestone_id: z.string().uuid().nullable().optional(),
});

export const disputeSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});

export const arbitratorSchema = z.object({
  user_id: z.string().uuid(),
});

export const tradeDocumentSchema = z.object({
  name: z.string().trim().min(1).max(180),
  media_type: z.string().trim().min(1).max(120),
  size_bytes: z.number().int().positive().max(8 * 1024 * 1024),
  milestone_id: z.string().uuid().nullable().optional(),
});

export const tradeDocumentUploadSchema = z.object({
  name: z.string().trim().min(1).max(180),
  media_type: z.string().trim().regex(/^[\w.+-]+\/[\w.+-]+$/, 'Expected a media type such as application/pdf').max(120),
  size_bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/, 'Expected a hex SHA-256'),
  milestone_id: z.string().uuid().nullable().optional(),
});

export const tradeDocumentParamsSchema = z.object({
  tradeId: z.string().uuid(),
  documentId: z.string().uuid(),
});

export const directFundingCallSchema = z.object({
  from_address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  usd_cents: cents,
});

export const directFundingReportSchema = directFundingCallSchema.extend({
  tx_hash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
});

export const deploymentRecordSchema = z.object({
  tx_hash: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
});

export const privateFinanceSchema = z.object({
  account_id: z.string().uuid(),
  kind: z.enum(['bridge', 'factoring']),
  payload: z.record(z.unknown()),
});
