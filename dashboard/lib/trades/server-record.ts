import type { ServerTradeDetail } from '../platformApi';
import { counterpartyStandingSuffix } from '../business-standing';
import {
  EVIDENCE_KINDS,
  type ChatMessage,
  type DisputeWindowDays,
  type EscrowStatus,
  type EvidenceKind,
  type MilestoneTaskStatus,
  type TradeRecord,
  type TradeRole,
} from './model';

const TASKS = new Set<MilestoneTaskStatus>(['open', 'window', 'disputed', 'released', 'refunded', 'ruled']);
const ESCROW = new Set<EscrowStatus>(['agreed', 'awaiting_funds', 'funded', 'released', 'refunded', 'lapsed', 'closed']);
const CONFIRMED_ESCROW = new Set<EscrowStatus>(['funded', 'released', 'refunded', 'closed']);

function evidenceKind(value: string): EvidenceKind {
  return (EVIDENCE_KINDS as readonly string[]).includes(value) ? (value as EvidenceKind) : 'acceptance';
}

function taskStatus(value: string): MilestoneTaskStatus {
  return TASKS.has(value as MilestoneTaskStatus) ? (value as MilestoneTaskStatus) : 'open';
}

function escrowStatus(value: string): EscrowStatus {
  return ESCROW.has(value as EscrowStatus) ? (value as EscrowStatus) : 'agreed';
}

function windowDays(value: number): DisputeWindowDays {
  return value === 14 ? 14 : 7;
}

function cents(value: string): string {
  return value.split('.')[0]?.replace(/\D/g, '') || '0';
}

/**
 * A shared trade as the window can render it.
 * Payments and settlement come from confirmed escrow, never from the application funding record.
 * Private finance stays off this record.
 */
export function recordFromServerTrade(trade: ServerTradeDetail): { record: TradeRecord; viewerIsGuest: boolean } {
  const viewerIsGuest = trade.your_role === 'guest';
  const role: TradeRole = trade.your_role === 'exporter' ? 'exporter' : 'importer';
  const escrow = escrowStatus(trade.escrow_status);
  const versions = trade.terms_versions;
  const effective = versions.find((version) => version.id === trade.effective_terms_version_id) ?? versions[versions.length - 1] ?? null;
  const confirmedCents = cents(trade.confirmed_funded_cents);
  const confirmedEscrow = CONFIRMED_ESCROW.has(escrow) && confirmedCents !== '0';
  const releaseConfirmed = escrow === 'released';
  const messages: ChatMessage[] = [
    ...trade.activity.map((event) => ({
      id: event.id,
      kind: 'system' as const,
      body: event.body,
      at: event.created_at,
    })),
    ...trade.messages.map((message) => {
      const participant = message.author_role === 'guest'
        ? trade.participants.find((person) => person.user_id === message.author_user_id) ?? null
        : null;
      return {
        id: message.id,
        kind: 'text' as const,
        author: message.author_role === 'exporter' ? 'exporter' as const : 'importer' as const,
        participantId: participant?.id ?? null,
        body: message.body,
        at: message.created_at,
      };
    }),
  ].sort((left, right) => left.at.localeCompare(right.at));

  const record: TradeRecord = {
    id: trade.id,
    reference: trade.reference,
    goods: trade.goods,
    amountCents: cents(trade.usd_cents),
    yourRole: role,
    businessName: role === 'exporter' ? trade.exporter_name : trade.importer_name,
    counterpartyName:
      (role === 'exporter' ? trade.importer_name : trade.exporter_name) +
      counterpartyStandingSuffix(
        role === 'exporter' ? trade.importer_verification : trade.exporter_verification,
        role === 'exporter' ? trade.importer_financial_access : trade.exporter_financial_access,
      ),
    termsVersion: effective?.version ?? versions.length,
    termsHistory: versions.map((version) => ({
      version: version.version,
      debtorSignedAt: version.importer_signed_at,
      supplierSignedAt: version.exporter_signed_at,
      proposedBy: role,
      proposedAt: version.locked_at ?? version.importer_signed_at ?? version.exporter_signed_at ?? '1970-01-01T00:00:00.000Z',
      note: version.note,
    })),
    participants: trade.participants.map((person) => ({
      id: person.id,
      name: person.name,
      organization: person.organization,
      email: person.email,
      access: person.access,
      addedAt: '1970-01-01T00:00:00.000Z',
    })),
    frozenAt: trade.frozen_at,
    freezeLiftImporterAt: trade.freeze_lift_importer_at,
    freezeLiftExporterAt: trade.freeze_lift_exporter_at,
    settlementConfirmedAt: releaseConfirmed ? 'on-chain' : null,
    reviewerName: trade.reviewer_name,
    reviewerKind: 'inspector',
    feeBearer: 'debtor',
    debtorSignedTermsAt: effective?.importer_signed_at ?? null,
    supplierSignedTermsAt: effective?.exporter_signed_at ?? null,
    fundingDeadline: effective?.body.funding_deadline ?? '',
    performanceDeadline: effective?.body.performance_deadline ?? '',
    escrowStatus: escrow,
    payments: confirmedEscrow
      ? [{ id: 'confirmed-escrow', amountCents: confirmedCents, source: 'balance', recordedAt: '1970-01-01T00:00:00.000Z' }]
      : [],
    fundedByFinance: false,
    pendingAgreement: null,
    milestones: trade.milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.title,
      amountCents: cents(milestone.usd_cents),
      evidenceKind: evidenceKind(milestone.evidence_kind),
      disputeWindowDays: windowDays(milestone.dispute_window_days),
      importerSignedAt: null,
      exporterSignedAt: null,
      evidenceAt: null,
      windowEndsOn: null,
      windowPassed: false,
      dispute: null,
      taskStatus: taskStatus(milestone.task_status),
      assignedToFinance: false,
    })),
    messages,
    documents: trade.documents.map((document) => ({
      id: document.id,
      name: document.name,
      kind: 'other',
      mediaType: document.media_type,
      sizeBytes: document.size_bytes,
      addedBy: role,
      addedByParticipantId: null,
      addedAt: document.added_at,
      milestoneId: document.milestone_id,
    })),
    bridge: null,
    factoring: null,
    createdAt: messages[0]?.at ?? '1970-01-01T00:00:00.000Z',
  };
  return { record, viewerIsGuest };
}
