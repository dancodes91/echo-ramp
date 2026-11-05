import type { ServerTradeSummary } from '../platformApi';
import {
  EVIDENCE_KINDS,
  projectTradeView,
  type EscrowStatus,
  type EvidenceKind,
  type MilestoneTaskStatus,
  type TradeRecord,
  type TradeRole,
} from './model';
import { tradePathway } from './pathway';

const TASKS = new Set<MilestoneTaskStatus>(['open', 'window', 'disputed', 'released', 'refunded', 'ruled']);
const ESCROW = new Set<EscrowStatus>([
  'agreed',
  'awaiting_funds',
  'funded',
  'released',
  'refunded',
  'lapsed',
  'closed',
]);
const FUNDS_RECORDED = new Set<EscrowStatus>(['funded', 'released', 'refunded', 'closed']);

function evidenceKind(value: string): EvidenceKind {
  return (EVIDENCE_KINDS as readonly string[]).includes(value) ? (value as EvidenceKind) : 'acceptance';
}

function taskStatus(value: string): MilestoneTaskStatus {
  return TASKS.has(value as MilestoneTaskStatus) ? (value as MilestoneTaskStatus) : 'open';
}

function escrowStatus(value: string): EscrowStatus {
  return ESCROW.has(value as EscrowStatus) ? (value as EscrowStatus) : 'agreed';
}

/** Progress for a persisted trade. The numbers come from tradePathway, the same helper as the demonstration. */
export function pathwayForServerTrade(trade: ServerTradeSummary): { placeLine: string; actorLine: string } {
  const role: TradeRole = trade.your_role === 'exporter' ? 'exporter' : 'importer';
  const escrow = escrowStatus(trade.escrow_status);
  const recorded = FUNDS_RECORDED.has(escrow);
  const record: TradeRecord = {
    id: trade.id,
    reference: trade.reference,
    goods: trade.goods,
    amountCents: trade.usd_cents,
    yourRole: role,
    counterpartyName: 'Counterparty',
    businessName: 'Your business',
    termsVersion: 1,
    termsHistory: [],
    participants: [],
    frozenAt: trade.frozen ? trade.importer_signed_at ?? trade.exporter_signed_at ?? '1970-01-01T00:00:00.000Z' : null,
    freezeLiftImporterAt: null,
    freezeLiftExporterAt: null,
    settlementConfirmedAt: escrow === 'released' ? 'on-chain' : null,
    reviewerName: '',
    reviewerKind: 'inspector',
    feeBearer: 'debtor',
    debtorSignedTermsAt: trade.importer_signed_at,
    supplierSignedTermsAt: trade.exporter_signed_at,
    fundingDeadline: '',
    performanceDeadline: '',
    escrowStatus: escrow,
    payments: recorded
      ? [{ id: 'recorded', amountCents: trade.usd_cents, source: 'balance', recordedAt: '1970-01-01T00:00:00.000Z' }]
      : [],
    fundedByFinance: false,
    pendingAgreement: null,
    milestones: trade.milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.title,
      amountCents: milestone.usd_cents,
      evidenceKind: evidenceKind(milestone.evidence_kind),
      disputeWindowDays: 7,
      importerSignedAt: null,
      exporterSignedAt: null,
      evidenceAt: null,
      windowEndsOn: null,
      windowPassed: false,
      dispute: null,
      taskStatus: taskStatus(milestone.task_status),
      assignedToFinance: false,
    })),
    messages: [],
    documents: trade.documents.map((document) => ({
      id: document.id,
      name: 'Document',
      kind: 'other',
      mediaType: 'application/octet-stream',
      sizeBytes: 1,
      addedBy: role,
      addedByParticipantId: null,
      addedAt: '1970-01-01T00:00:00.000Z',
      milestoneId: document.milestone_id,
    })),
    bridge: null,
    factoring: null,
    createdAt: '1970-01-01T00:00:00.000Z',
  };
  const pathway = tradePathway(projectTradeView(record, role));
  if (trade.your_role === 'guest' && pathway.currentId) {
    const current = pathway.steps.find((step) => step.id === pathway.currentId);
    if (current?.action) {
      return {
        placeLine: pathway.placeLine,
        actorLine: 'You can read this trade. Signing and funding stay with the businesses.',
      };
    }
  }
  return { placeLine: pathway.placeLine, actorLine: pathway.actorLine };
}
