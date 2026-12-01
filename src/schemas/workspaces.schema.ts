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

const catalogueModule = z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N']);

export const catalogueShapeSchema = z.object({
  template: z.enum(['A', 'B', 'C']),
  custody_route: z.enum(['bank_fiat', 'regulated_stablecoin']),
  custody_holder: z.string().trim().min(1).max(160),
  financed: z.boolean(),
  include_conditional: z.boolean(),
  modules: z.array(catalogueModule).min(1).max(14),
  arbiter_name: z.string().trim().min(1).max(120),
  arbiter_email: z.string().trim().max(160).refine((value) => value === '' || z.string().email().safeParse(value).success, {
    message: 'Enter the arbiter email or leave it blank.',
  }),
  legs: z.array(z.object({
    position: z.union([z.literal(1), z.literal(2)]),
    goods: z.string().trim().min(1).max(240),
    usd_cents: cents,
    quantity: z.string().trim().min(1).max(80),
    incoterm: z.string().trim().min(1).max(40),
    load_port: z.string().trim().min(1).max(80),
    discharge_port: z.string().trim().min(1).max(80),
  })).min(1).max(2),
});

export const reconciliationCheckSchema = z.object({
  check_id: z.enum(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07']),
  status: z.enum(['open', 'passed', 'not_applicable']),
  note: z.string().trim().max(500).optional(),
});

export const scheduleGateParamsSchema = z.object({
  tradeId: z.string().uuid(),
  gateId: z.string().uuid(),
});

export const gateResultSchema = z.object({
  result: z.enum(['pass', 'fail', 'adjust']),
  note: z.string().trim().max(500).optional(),
});

export const gateObjectionSchema = z.object({
  note: z.string().trim().min(1).max(500),
});

export const gateDirectionSchema = z.object({
  direction: z.enum(['release', 'partial', 'hold', 'refund']),
  note: z.string().trim().max(500).optional(),
  usd_cents: cents,
});

export const gateEvidenceSchema = z.object({
  document_id: z.string().uuid(),
});
