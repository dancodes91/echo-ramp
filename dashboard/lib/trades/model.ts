/**
 * Review-only trade room.
 *
 * One record can hold both an importer bridge request and an exporter
 * factoring request. projectTradeView is the only way a screen reads the
 * record: the other party's finance is dropped, and it never enters the
 * shared thread or the document folder.
 *
 * Amounts are integer USD cents as strings. Nothing here prices a fee.
 */

export type TradeRole = 'importer' | 'exporter';

export type DocumentKind =
  | 'invoice'
  | 'bill_of_lading'
  | 'packing_list'
  | 'certificate'
  | 'other';

export type TenorDays = 30 | 60 | 90;

export type EscrowStatus =
  | 'agreed'
  | 'awaiting_funds'
  | 'funded'
  | 'lapsed'
  | 'released'
  | 'refunded'
  | 'closed';

/** Shown on the deal. In progress and disputed are derived from the milestones. */
export type MemberStatus = EscrowStatus | 'in_progress' | 'disputed';

export type ReviewerKind = 'inspector' | 'lawyer' | 'institution';

export type FeeBearer = 'supplier' | 'debtor' | 'split';

export type EvidenceKind = 'bill_of_lading' | 'shipment' | 'inspection' | 'delivery' | 'acceptance';

export type DisputeWindowDays = 7 | 14;

export type FundingSource = 'balance' | 'bank' | 'finance';

export type RulingKind = 'release' | 'refund' | 'split';

export type MilestoneTaskStatus = 'open' | 'window' | 'disputed' | 'released' | 'refunded' | 'ruled';

export type FundingPayment = {
  id: string;
  amountCents: string;
  source: FundingSource;
  recordedAt: string;
};

export type MilestoneDispute = {
  reason: string;
  raisedBy: TradeRole;
  raisedAt: string;
  debtorFeeAt: string | null;
  supplierFeeAt: string | null;
  ruling: RulingKind | null;
  supplierShareBps: number | null;
  ruledAt: string | null;
};

export type PendingAgreement = {
  kind: 'extension' | 'cancel' | 'split';
  performanceDate: string | null;
  supplierShareBps: number | null;
  debtorSignedAt: string | null;
  supplierSignedAt: string | null;
};

export type Milestone = {
  id: string;
  title: string;
  amountCents: string;
  evidenceKind: EvidenceKind;
  disputeWindowDays: DisputeWindowDays;
  importerSignedAt: string | null;
  exporterSignedAt: string | null;
  evidenceAt: string | null;
  windowEndsOn: string | null;
  windowPassed: boolean;
  dispute: MilestoneDispute | null;
  taskStatus: MilestoneTaskStatus;
  assignedToFinance: boolean;
};

export type TextMessage = {
  id: string;
  kind: 'text';
  author: TradeRole;
  participantId: string | null;
  body: string;
  at: string;
};

export type FileMessage = {
  id: string;
  kind: 'file';
  author: TradeRole;
  participantId: string | null;
  documentId: string;
  name: string;
  at: string;
};

export type SystemMessage = {
  id: string;
  kind: 'system';
  body: string;
  at: string;
};

export type ChatMessage = TextMessage | FileMessage | SystemMessage;

export type GuestAccess = 'view_message' | 'view_message_attach';

/** A commercial terms snapshot. Older signatures stay here when a new version is proposed. */
export type TermsVersion = {
  version: number;
  debtorSignedAt: string | null;
  supplierSignedAt: string | null;
  proposedBy: TradeRole;
  proposedAt: string;
  note: string;
};

/** A person on one trade. Access never includes private funding or a signature. */
export type TradeParticipant = {
  id: string;
  name: string;
  organization: string;
  email: string | null;
  access: GuestAccess;
  addedAt: string;
};

export type TradeDocument = {
  id: string;
  name: string;
  kind: DocumentKind;
  mediaType: string;
  sizeBytes: number;
  addedBy: TradeRole;
  addedByParticipantId: string | null;
  addedAt: string;
  milestoneId: string | null;
};

export type BridgeRequest = {
  amountCents: string;
  tenorDays: TenorDays;
  requestedAt: string;
};

export type FactoringRequest = {
  invoiceAmountCents: string;
  advanceAmountCents: string;
  requestedAt: string;
};

export type TradeRecord = {
  id: string;
  reference: string;
  goods: string;
  amountCents: string;
  yourRole: TradeRole;
  counterpartyName: string;
  businessName: string;
  termsVersion: number;
  termsHistory: TermsVersion[];
  participants: TradeParticipant[];
  frozenAt: string | null;
  freezeLiftImporterAt: string | null;
  freezeLiftExporterAt: string | null;
  /** Set only when a Safe settlement is confirmed. Commercial acceptance does not set it. */
  settlementConfirmedAt: string | null;
  reviewerName: string;
  reviewerKind: ReviewerKind;
  feeBearer: FeeBearer;
  debtorSignedTermsAt: string | null;
  supplierSignedTermsAt: string | null;
  fundingDeadline: string;
  performanceDeadline: string;
  escrowStatus: EscrowStatus;
  payments: FundingPayment[];
  fundedByFinance: boolean;
  pendingAgreement: PendingAgreement | null;
  milestones: Milestone[];
  messages: ChatMessage[];
  documents: TradeDocument[];
  bridge: BridgeRequest | null;
  factoring: FactoringRequest | null;
  createdAt: string;
};

export type TradeFinanceView =
  | { kind: 'bridge'; request: BridgeRequest | null; bookFunded: boolean }
  | { kind: 'factoring'; request: FactoringRequest | null; earlyMilestoneIds: string[] };

export type TradeView = {
  id: string;
  reference: string;
  goods: string;
  amountCents: string;
  yourRole: TradeRole;
  viewingAs: TradeRole;
  preview: boolean;
  counterpartyName: string;
  businessName: string;
  correspondentName: string;
  reviewerName: string;
  termsVersion: number;
  termsHistory: TermsVersion[];
  participants: TradeParticipant[];
  frozenAt: string | null;
  freezeLiftImporterAt: string | null;
  freezeLiftExporterAt: string | null;
  settlementConfirmedAt: string | null;
  reviewerKind: ReviewerKind;
  feeBearer: FeeBearer;
  debtorSignedTermsAt: string | null;
  supplierSignedTermsAt: string | null;
  fundingDeadline: string;
  performanceDeadline: string;
  escrowStatus: EscrowStatus;
  memberStatus: MemberStatus;
  payments: FundingPayment[];
  pendingAgreement: PendingAgreement | null;
  milestones: Milestone[];
  messages: ChatMessage[];
  documents: TradeDocument[];
  finance: TradeFinanceView;
};

export type TradeListItem = {
  id: string;
  reference: string;
  goods: string;
  counterpartyName: string;
  yourRole: TradeRole;
  amountCents: string;
  lastMessage: string;
  documentCount: number;
  milestonesComplete: number;
  milestoneCount: number;
  yourFinanceRequested: boolean;
};

export type TradeResult = { ok: true; record: TradeRecord } | { ok: false; error: string };

export type IncomingFile = {
  id: string;
  messageId: string;
  systemMessageId: string;
  name: string;
  kind: DocumentKind;
  mediaType: string;
  sizeBytes: number;
  milestoneId?: string | null;
};

export const MIN_TRADE_CENTS = '1000000';
export const MAX_MILESTONES = 4;
export const SAMPLE_LOCK_FEE_BPS = 50;

export const ESCROW_STATUS_LABEL: Record<MemberStatus, string> = {
  agreed: 'Agreed',
  awaiting_funds: 'Awaiting funds',
  funded: 'Funded',
  in_progress: 'In progress',
  disputed: 'Disputed',
  released: 'Released',
  refunded: 'Refunded',
  lapsed: 'Lapsed',
  closed: 'Closed',
};

export const REVIEWER_KIND_LABEL: Record<ReviewerKind, string> = {
  inspector: 'Inspector',
  lawyer: 'Trade lawyer',
  institution: 'Institution',
};

export const FEE_BEARER_LABEL: Record<FeeBearer, string> = {
  supplier: 'Exporter',
  debtor: 'Importer',
  split: 'Split',
};

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  bill_of_lading: 'Bill of lading',
  shipment: 'Shipment',
  inspection: 'Inspection',
  delivery: 'Delivery',
  acceptance: 'Acceptance',
};

export const FUNDING_SOURCE_LABEL: Record<FundingSource, string> = {
  balance: 'Own balance',
  bank: 'Bank transfer',
  finance: 'Finance',
};

export const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  'bill_of_lading',
  'shipment',
  'inspection',
  'delivery',
  'acceptance',
];

export const DISPUTE_WINDOWS: readonly DisputeWindowDays[] = [7, 14];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_MILESTONES = [
  'Order agreed',
  'Shipment booked',
  'Goods shipped',
  'Documents accepted',
] as const;

export const DOCUMENT_KINDS: readonly DocumentKind[] = [
  'invoice',
  'bill_of_lading',
  'packing_list',
  'certificate',
  'other',
];

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  invoice: 'Invoice',
  bill_of_lading: 'Bill of lading',
  packing_list: 'Packing list',
  certificate: 'Certificate of origin',
  other: 'Other',
};

export const TENOR_DAYS: readonly TenorDays[] = [30, 60, 90];

/** Review files stay in this browser. The cap keeps that store bounded. */
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

const USD_INPUT = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
const CENTS = /^(?:0|[1-9]\d*)$/;
const MAX_TEXT = 4000;

export function otherRole(role: TradeRole): TradeRole {
  return role === 'importer' ? 'exporter' : 'importer';
}

export function roleLabel(role: TradeRole): string {
  return role === 'importer' ? 'Importer' : 'Exporter';
}

export function companyName(
  record: { yourRole: TradeRole; counterpartyName: string; businessName?: string },
  role: TradeRole,
): string {
  if (role === record.yourRole) {
    return record.businessName?.trim() || 'Your business';
  }
  return record.counterpartyName;
}

export function partyLabel(role: TradeRole): string {
  return role === 'importer' ? 'The importer' : 'The exporter';
}

export function parseUsdToCents(value: string): string | null {
  const trimmed = value.trim();
  if (!USD_INPUT.test(trimmed)) {
    return null;
  }
  const [whole, fraction = ''] = trimmed.split('.');
  const cents = `${whole}${fraction.padEnd(2, '0')}`.replace(/^0+(?=\d)/, '');
  if (cents === '0') {
    return null;
  }
  return cents;
}

export function formatUsdFromCents(cents: string): string {
  const digits = cents.replace(/\D/g, '').replace(/^0+(?=\d)/, '') || '0';
  const padded = digits.padStart(3, '0');
  const splitAt = padded.length - 2;
  const whole = padded.slice(0, splitAt).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = padded.slice(splitAt);
  return `${whole}.${fraction}`;
}

export function compareCents(left: string, right: string): -1 | 0 | 1 {
  const a = left.replace(/^0+(?=\d)/, '') || '0';
  const b = right.replace(/^0+(?=\d)/, '') || '0';
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) {
    return 0;
  }
  if (a.length !== b.length) {
    return a.length < b.length ? -1 : 1;
  }
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isInteger(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.trunc(bytes / 1024)} KB`;
  }
  const whole = Math.trunc(bytes / (1024 * 1024));
  const tenth = Math.trunc(((bytes % (1024 * 1024)) * 10) / (1024 * 1024));
  return `${whole}.${tenth} MB`;
}

export function isPreviewable(mediaType: string): boolean {
  if (mediaType === 'application/pdf') {
    return true;
  }
  return mediaType.startsWith('image/') && mediaType !== 'image/svg+xml';
}

export function guessDocumentKind(name: string): DocumentKind {
  const lower = name.toLowerCase();
  if (lower.includes('invoice')) {
    return 'invoice';
  }
  if (lower.includes('lading')) {
    return 'bill_of_lading';
  }
  if (lower.includes('packing')) {
    return 'packing_list';
  }
  if (lower.includes('certificate') || lower.includes('origin')) {
    return 'certificate';
  }
  return 'other';
}

export function authorDisplayName(
  trade: { yourRole: TradeRole; counterpartyName: string; businessName?: string },
  viewingAs: TradeRole,
  author: TradeRole,
): string {
  if (author === viewingAs) {
    return 'You';
  }
  return companyName(trade, author);
}

export function correspondentName(record: TradeRecord, viewingAs: TradeRole): string {
  return companyName(record, otherRole(viewingAs));
}

export function termsSigned(record: Pick<TradeRecord, 'debtorSignedTermsAt' | 'supplierSignedTermsAt'>): boolean {
  return Boolean(record.debtorSignedTermsAt && record.supplierSignedTermsAt);
}

export function recordedCents(record: Pick<TradeRecord, 'payments'>): string {
  return sumCents(record.payments.map((payment) => payment.amountCents));
}

export function remainingCents(record: Pick<TradeRecord, 'amountCents' | 'payments'>): string {
  const left = BigInt(record.amountCents) - BigInt(recordedCents(record));
  return left > 0n ? left.toString() : '0';
}

export function memberStatus(record: TradeRecord): MemberStatus {
  if (
    record.escrowStatus === 'agreed' ||
    record.escrowStatus === 'lapsed' ||
    record.escrowStatus === 'released' ||
    record.escrowStatus === 'refunded' ||
    record.escrowStatus === 'closed'
  ) {
    return record.escrowStatus;
  }
  if (record.milestones.some((milestone) => milestone.taskStatus === 'disputed')) {
    return 'disputed';
  }
  if (record.escrowStatus === 'funded' && record.milestones.some((milestone) => milestone.taskStatus !== 'open')) {
    return 'in_progress';
  }
  return record.escrowStatus;
}

export function milestoneSettled(milestone: Milestone): boolean {
  return milestone.taskStatus === 'released' || milestone.taskStatus === 'refunded' || milestone.taskStatus === 'ruled';
}

export function shipmentEvidenced(milestone: Milestone): boolean {
  return (
    Boolean(milestone.evidenceAt) &&
    (milestone.evidenceKind === 'bill_of_lading' || milestone.evidenceKind === 'shipment')
  );
}

function visibleMilestone(milestone: Milestone, role: TradeRole): Milestone {
  return {
    ...milestone,
    dispute: milestone.dispute ? { ...milestone.dispute } : null,
    assignedToFinance: role === 'exporter' ? milestone.assignedToFinance : false,
  };
}

function visiblePayments(record: TradeRecord, role: TradeRole): FundingPayment[] {
  return record.payments.map((payment) => ({
    ...payment,
    source: role === 'exporter' && payment.source === 'finance' ? 'balance' : payment.source,
  }));
}

export function projectTradeView(record: TradeRecord, role: TradeRole): TradeView {
  const finance: TradeFinanceView =
    role === 'importer'
      ? {
          kind: 'bridge',
          request: record.bridge ? { ...record.bridge } : null,
          bookFunded: record.fundedByFinance,
        }
      : {
          kind: 'factoring',
          request: record.factoring ? { ...record.factoring } : null,
          earlyMilestoneIds: record.milestones.filter((milestone) => milestone.assignedToFinance).map((milestone) => milestone.id),
        };

  return {
    id: record.id,
    reference: record.reference,
    goods: record.goods,
    amountCents: record.amountCents,
    yourRole: record.yourRole,
    viewingAs: role,
    preview: role !== record.yourRole,
    counterpartyName: record.counterpartyName,
    businessName: record.businessName,
    correspondentName: correspondentName(record, role),
    reviewerName: record.reviewerName,
    termsVersion: record.termsVersion,
    termsHistory: record.termsHistory.map((version) => ({ ...version })),
    participants: record.participants.map((person) => ({ ...person })),
    frozenAt: record.frozenAt,
    freezeLiftImporterAt: record.freezeLiftImporterAt,
    freezeLiftExporterAt: record.freezeLiftExporterAt,
    settlementConfirmedAt: record.settlementConfirmedAt,
    reviewerKind: record.reviewerKind,
    feeBearer: record.feeBearer,
    debtorSignedTermsAt: record.debtorSignedTermsAt,
    supplierSignedTermsAt: record.supplierSignedTermsAt,
    fundingDeadline: record.fundingDeadline,
    performanceDeadline: record.performanceDeadline,
    escrowStatus: record.escrowStatus,
    memberStatus: memberStatus(record),
    payments: visiblePayments(record, role),
    pendingAgreement: record.pendingAgreement ? { ...record.pendingAgreement } : null,
    milestones: record.milestones.map((milestone) => visibleMilestone(milestone, role)),
    messages: record.messages.map((message) => ({ ...message })),
    documents: record.documents.map((document) => ({ ...document })),
    finance,
  };
}

export function tradeListItem(record: TradeRecord): TradeListItem {
  const last = record.messages[record.messages.length - 1];
  let lastMessage = 'No messages yet';
  if (last?.kind === 'text' || last?.kind === 'system') {
    lastMessage = last.body;
  } else if (last?.kind === 'file') {
    lastMessage = last.name;
  }
  return {
    id: record.id,
    reference: record.reference,
    goods: record.goods,
    counterpartyName: record.counterpartyName,
    yourRole: record.yourRole,
    amountCents: record.amountCents,
    lastMessage,
    documentCount: record.documents.length,
    milestonesComplete: record.milestones.filter((milestone) => milestoneSettled(milestone)).length,
    milestoneCount: record.milestones.length,
    yourFinanceRequested: record.yourRole === 'importer' ? record.bridge != null : record.factoring != null,
  };
}

export function sharedThreadText(record: TradeRecord): string {
  return record.messages
    .map((message) => (message.kind === 'file' ? message.name : message.body))
    .join('\n');
}

export function isTradeRecord(value: unknown): value is TradeRecord {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<TradeRecord>;
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    (record.yourRole === 'importer' || record.yourRole === 'exporter') &&
    typeof record.reference === 'string' &&
    typeof record.amountCents === 'string' &&
    Array.isArray(record.milestones) &&
    Array.isArray(record.messages) &&
    Array.isArray(record.documents) &&
    (record.bridge === null || typeof record.bridge === 'object') &&
    (record.factoring === null || typeof record.factoring === 'object')
  );
}

export function splitEvenCents(totalCents: string, count: number): string[] {
  if (count <= 0 || !CENTS.test(totalCents)) {
    return [];
  }
  const total = BigInt(totalCents);
  const share = total / BigInt(count);
  const remainder = total % BigInt(count);
  return Array.from({ length: count }, (_, index) => {
    const extra = index === count - 1 ? remainder : 0n;
    return (share + extra).toString();
  });
}

export function sumCents(values: readonly string[]): string {
  return values.reduce((sum, value) => (BigInt(sum) + BigInt(value)).toString(), '0');
}

export function allMilestonesSigned(record: TradeRecord): boolean {
  return (
    record.milestones.length > 0 &&
    record.milestones.every((milestone) => milestone.importerSignedAt && milestone.exporterSignedAt)
  );
}

function kept<T>(record: object, key: string, fallback: T): T {
  return Object.prototype.hasOwnProperty.call(record, key) ? (record as Record<string, T>)[key] : fallback;
}

function evidenceFromTitle(title: string): EvidenceKind {
  const lower = title.toLowerCase();
  if (lower.includes('lading')) {
    return 'bill_of_lading';
  }
  if (lower.includes('ship')) {
    return 'shipment';
  }
  if (lower.includes('inspect')) {
    return 'inspection';
  }
  if (lower.includes('deliver')) {
    return 'delivery';
  }
  return 'acceptance';
}

function fillMilestone(milestone: Milestone, amountCents: string): Milestone {
  const evidenceKind = isEvidenceKind(milestone.evidenceKind) ? milestone.evidenceKind : evidenceFromTitle(milestone.title);
  const taskStatus = isTaskStatus(milestone.taskStatus) ? milestone.taskStatus : 'open';
  return {
    id: milestone.id,
    title: milestone.title,
    amountCents,
    evidenceKind,
    disputeWindowDays: milestone.disputeWindowDays === 14 ? 14 : 7,
    importerSignedAt: milestone.importerSignedAt ?? null,
    exporterSignedAt: milestone.exporterSignedAt ?? null,
    evidenceAt: milestone.evidenceAt ?? null,
    windowEndsOn: milestone.windowEndsOn ?? null,
    windowPassed: milestone.windowPassed === true,
    dispute: milestone.dispute ?? null,
    taskStatus,
    assignedToFinance: milestone.assignedToFinance === true,
  };
}

/** Fills escrow fields on a trade saved before those fields existed. */
export function withEscrowDefaults(record: TradeRecord): TradeRecord {
  const missingAmount = record.milestones.some((milestone) => !CENTS.test(milestone.amountCents ?? ''));
  const split = missingAmount ? splitEvenCents(record.amountCents, record.milestones.length) : [];
  const escrowStatus = record.escrowStatus ?? 'awaiting_funds';
  const legacyOpen = escrowStatus !== 'agreed';
  return {
    ...record,
    reviewerName: record.reviewerName?.trim() || 'Independent reviewer',
    reviewerKind: isReviewerKind(record.reviewerKind) ? record.reviewerKind : 'lawyer',
    feeBearer: isFeeBearer(record.feeBearer) ? record.feeBearer : 'split',
    debtorSignedTermsAt: kept(record, 'debtorSignedTermsAt', legacyOpen ? record.createdAt : null),
    supplierSignedTermsAt: kept(record, 'supplierSignedTermsAt', legacyOpen ? record.createdAt : null),
    fundingDeadline: record.fundingDeadline ?? '',
    performanceDeadline: record.performanceDeadline ?? '',
    businessName:
      record.businessName?.trim() ||
      (record.id === 'trade-cocoa' || record.id === 'trade-discussion'
        ? 'Northgate Foods Ltd'
        : record.id === 'trade-textiles'
          ? 'Harbour Mill Co.'
          : 'Your business'),
    termsVersion: record.termsVersion ?? 1,
    termsHistory: Array.isArray(record.termsHistory) ? record.termsHistory : [],
    participants: Array.isArray(record.participants) ? record.participants : [],
    frozenAt: record.frozenAt ?? null,
    freezeLiftImporterAt: record.freezeLiftImporterAt ?? null,
    freezeLiftExporterAt: record.freezeLiftExporterAt ?? null,
    settlementConfirmedAt: record.settlementConfirmedAt ?? null,
    messages: (record.messages ?? []).map((message) =>
      message.kind === 'system' ? message : { ...message, participantId: message.participantId ?? null },
    ),
    documents: (record.documents ?? []).map((document) => ({
      ...document,
      milestoneId: document.milestoneId ?? null,
      addedByParticipantId: document.addedByParticipantId ?? null,
    })),
    escrowStatus,
    payments: Array.isArray(record.payments) ? record.payments : [],
    fundedByFinance: record.fundedByFinance === true,
    pendingAgreement: record.pendingAgreement ?? null,
    milestones: record.milestones.map((milestone, index) =>
      fillMilestone(milestone, CENTS.test(milestone.amountCents ?? '') ? milestone.amountCents : (split[index] ?? '0')),
    ),
  };
}

export function createTrade(input: {
  id: string;
  reference: string;
  goods: string;
  amountCents: string;
  yourRole: TradeRole;
  counterpartyName: string;
  businessName?: string;
  reviewerName: string;
  reviewerKind?: ReviewerKind;
  feeBearer?: FeeBearer;
  fundingDeadline: string;
  performanceDeadline: string;
  milestones: {
    id: string;
    title: string;
    amountCents: string;
    evidenceKind?: EvidenceKind;
    disputeWindowDays?: DisputeWindowDays;
  }[];
  now: string;
}): TradeResult {
  const reference = input.reference.trim();
  const goods = input.goods.trim();
  const counterpartyName = input.counterpartyName.trim();
  if (!counterpartyName || counterpartyName.length > 80) {
    return { ok: false, error: "Enter the other party's name." };
  }
  if (!reference || reference.length > 80) {
    return { ok: false, error: 'Enter a reference.' };
  }
  if (!goods || goods.length > 240) {
    return { ok: false, error: 'Enter what is being shipped.' };
  }
  if (!CENTS.test(input.amountCents)) {
    return { ok: false, error: 'Enter an amount in USD, with up to 2 decimal places.' };
  }
  if (compareCents(input.amountCents, MIN_TRADE_CENTS) < 0) {
    return { ok: false, error: 'Enter at least USD 10,000.' };
  }
  const reviewerName = input.reviewerName.trim();
  if (!reviewerName || reviewerName.length > 80) {
    return { ok: false, error: 'Enter the reviewer.' };
  }
  if (!DAY.test(input.fundingDeadline) || !DAY.test(input.performanceDeadline)) {
    return { ok: false, error: 'Enter the funding date and the performance date.' };
  }
  const milestones = input.milestones
    .map((milestone) => ({
      id: milestone.id,
      title: milestone.title.trim(),
      amountCents: milestone.amountCents,
      evidenceKind: milestone.evidenceKind,
      disputeWindowDays: milestone.disputeWindowDays,
    }))
    .filter((milestone) => milestone.title.length > 0)
    .map((milestone) => ({
      ...milestone,
      title: milestone.title.slice(0, 80),
    }));
  if (milestones.length === 0) {
    return { ok: false, error: 'Add at least one milestone.' };
  }
  if (milestones.length > MAX_MILESTONES) {
    return { ok: false, error: 'A trade can have up to four milestones.' };
  }
  if (milestones.some((milestone) => !CENTS.test(milestone.amountCents) || BigInt(milestone.amountCents) === 0n)) {
    return { ok: false, error: 'Enter an amount for each milestone.' };
  }
  const amountCents = input.amountCents.replace(/^0+(?=\d)/, '');
  const normalizedMilestones = milestones.map((milestone) =>
    fillMilestone(
      {
        id: milestone.id,
        title: milestone.title,
        amountCents: BigInt(milestone.amountCents).toString(),
        evidenceKind: isEvidenceKind(milestone.evidenceKind) ? milestone.evidenceKind : evidenceFromTitle(milestone.title),
        disputeWindowDays: milestone.disputeWindowDays === 14 ? 14 : 7,
        importerSignedAt: null,
        exporterSignedAt: null,
        evidenceAt: null,
        windowEndsOn: null,
        windowPassed: false,
        dispute: null,
        taskStatus: 'open',
        assignedToFinance: false,
      },
      BigInt(milestone.amountCents).toString(),
    ),
  );
  if (sumCents(normalizedMilestones.map((milestone) => milestone.amountCents)) !== amountCents) {
    return { ok: false, error: 'Milestone amounts must add up to the trade amount.' };
  }
  return {
    ok: true,
    record: {
      id: input.id,
      reference,
      goods,
      amountCents,
      yourRole: input.yourRole,
      counterpartyName,
      businessName: input.businessName?.trim() || 'Your business',
      termsVersion: 1,
      termsHistory: [],
      participants: [],
      frozenAt: null,
      freezeLiftImporterAt: null,
      freezeLiftExporterAt: null,
      settlementConfirmedAt: null,
      reviewerName,
      reviewerKind: isReviewerKind(input.reviewerKind) ? input.reviewerKind : 'lawyer',
      feeBearer: isFeeBearer(input.feeBearer) ? input.feeBearer : 'split',
      debtorSignedTermsAt: null,
      supplierSignedTermsAt: null,
      fundingDeadline: input.fundingDeadline,
      performanceDeadline: input.performanceDeadline,
      escrowStatus: 'agreed',
      payments: [],
      fundedByFinance: false,
      pendingAgreement: null,
      milestones: normalizedMilestones,
      messages: [],
      documents: [],
      bridge: null,
      factoring: null,
      createdAt: input.now,
    },
  };
}

export function sendText(
  record: TradeRecord,
  input: { role: TradeRole; body: string; id: string; now: string },
): TradeResult {
  const body = input.body.trim();
  if (!body) {
    return { ok: false, error: 'Write a message before sending.' };
  }
  if (body.length > MAX_TEXT) {
    return { ok: false, error: 'That message is too long.' };
  }
  return {
    ok: true,
    record: appendMessage(record, {
      id: input.id,
      kind: 'text',
      author: input.role,
      participantId: null,
      body,
      at: input.now,
    }),
  };
}

export function shareDocuments(
  record: TradeRecord,
  role: TradeRole,
  files: IncomingFile[],
  now: string,
): TradeResult {
  if (files.length === 0) {
    return { ok: false, error: 'Choose a file.' };
  }
  let next = record;
  for (const file of files) {
    if (!Number.isInteger(file.sizeBytes) || file.sizeBytes <= 0) {
      return { ok: false, error: `${sanitizeFileName(file.name)} is empty.` };
    }
    if (file.sizeBytes > MAX_DOCUMENT_BYTES) {
      return { ok: false, error: `${sanitizeFileName(file.name)} is larger than 8MB.` };
    }
    if (!isDocumentKind(file.kind)) {
      return { ok: false, error: 'Choose a document kind.' };
    }
    const name = sanitizeFileName(file.name);
    const document: TradeDocument = {
      id: file.id,
      name,
      kind: file.kind,
      mediaType: file.mediaType.trim().slice(0, 120) || 'application/octet-stream',
      sizeBytes: file.sizeBytes,
      addedBy: role,
      addedByParticipantId: null,
      addedAt: now,
      milestoneId: file.milestoneId ?? null,
    };
    next = {
      ...next,
      documents: [...next.documents, document],
    };
    next = appendMessage(next, {
      id: file.messageId,
      kind: 'file',
      author: role,
      participantId: null,
      documentId: file.id,
      name,
      at: now,
    });
    next = appendMessage(next, {
      id: file.systemMessageId,
      kind: 'system',
      body: `${partyLabel(role)} added ${name}.`,
      at: now,
    });
  }
  return { ok: true, record: next };
}

export function removeDocument(
  record: TradeRecord,
  role: TradeRole,
  documentId: string,
  messageId: string,
  now: string,
): TradeResult {
  const document = record.documents.find((item) => item.id === documentId);
  if (!document) {
    return { ok: false, error: 'That file is no longer in the folder.' };
  }
  if (document.addedBy !== role) {
    return { ok: false, error: 'Only the person who added this file can remove it.' };
  }
  const next = appendMessage(
    { ...record, documents: record.documents.filter((item) => item.id !== documentId) },
    {
      id: messageId,
      kind: 'system',
      body: `${partyLabel(role)} removed ${document.name}.`,
      at: now,
    },
  );
  return { ok: true, record: next };
}

export function signMilestone(
  record: TradeRecord,
  role: TradeRole,
  milestoneId: string,
  messageId: string,
  now: string,
): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone) {
    return { ok: false, error: 'That milestone is not on this trade.' };
  }
  const field = role === 'importer' ? 'importerSignedAt' : 'exporterSignedAt';
  if (milestone[field]) {
    return { ok: false, error: 'You already signed this milestone.' };
  }
  const milestones = record.milestones.map((item) =>
    item.id === milestoneId ? { ...item, [field]: now } : item,
  );
  return {
    ok: true,
    record: appendMessage(
      { ...record, milestones },
      {
        id: messageId,
        kind: 'system',
        body: `${companyName(record, role)} signed ${milestone.title}.`,
        at: now,
      },
    ),
  };
}

export function addCalendarDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function sampleLockFeeCents(amountCents: string): string {
  if (!CENTS.test(amountCents)) {
    return '0';
  }
  return ((BigInt(amountCents) * BigInt(SAMPLE_LOCK_FEE_BPS)) / 10000n).toString();
}

function closeIfSettled(record: TradeRecord): TradeRecord {
  if (record.milestones.length === 0 || !record.milestones.every((milestone) => milestoneSettled(milestone))) {
    return record;
  }
  if (record.milestones.every((milestone) => milestone.taskStatus === 'released')) {
    return { ...record, escrowStatus: 'released', pendingAgreement: null };
  }
  if (record.milestones.every((milestone) => milestone.taskStatus === 'refunded')) {
    return { ...record, escrowStatus: 'refunded', pendingAgreement: null };
  }
  return { ...record, escrowStatus: 'closed', pendingAgreement: null };
}

function mapMilestone(record: TradeRecord, milestoneId: string, update: (milestone: Milestone) => Milestone): TradeRecord {
  return {
    ...record,
    milestones: record.milestones.map((milestone) => (milestone.id === milestoneId ? update(milestone) : milestone)),
  };
}

export function signTerms(record: TradeRecord, role: TradeRole, now: string): TradeResult {
  if (record.escrowStatus !== 'agreed') {
    return { ok: false, error: 'The terms are already signed.' };
  }
  const field = role === 'importer' ? 'debtorSignedTermsAt' : 'supplierSignedTermsAt';
  if (record[field]) {
    return { ok: false, error: 'You already signed the terms.' };
  }
  const next: TradeRecord = { ...record, [field]: now };
  const both = termsSigned(next);
  return {
    ok: true,
    record: appendMessage(
      both ? { ...next, escrowStatus: 'awaiting_funds' } : next,
      {
        id: `terms-${role}-${now}`,
        kind: 'system',
        body: both
          ? 'Both businesses signed the commercial terms. The trade is awaiting funds. This is not a Safe transaction signature.'
          : `${companyName(record, role)} signed the commercial terms. Funding stays closed until the other business signs. This is not a Safe transaction signature.`,
        at: now,
      },
    ),
  };
}

export function proposeTermsChange(record: TradeRecord, role: TradeRole, note: string, now: string): TradeResult {
  if (record.frozenAt) {
    return { ok: false, error: 'The whole trade is frozen. Terms stay as they are until the freeze is lifted.' };
  }
  if (record.escrowStatus !== 'agreed' && record.escrowStatus !== 'awaiting_funds') {
    return { ok: false, error: 'The funded terms stay in force until both businesses sign a new version.' };
  }
  const trimmed = note.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Describe the change.' };
  }
  const archived: TermsVersion = {
    version: record.termsVersion,
    debtorSignedAt: record.debtorSignedTermsAt,
    supplierSignedAt: record.supplierSignedTermsAt,
    proposedBy: role,
    proposedAt: now,
    note: trimmed,
  };
  const next: TradeRecord = {
    ...record,
    termsVersion: record.termsVersion + 1,
    termsHistory: [...record.termsHistory, archived],
    debtorSignedTermsAt: null,
    supplierSignedTermsAt: null,
    escrowStatus: 'agreed',
  };
  return {
    ok: true,
    record: appendMessage(next, {
      id: `terms-v-${next.termsVersion}-${now}`,
      kind: 'system',
      body: `${companyName(record, role)} proposed terms version ${next.termsVersion}. Signatures on version ${archived.version} stay on record and do not approve this version.`,
      at: now,
    }),
  };
}

export function addTradeParticipant(
  record: TradeRecord,
  input: { id: string; name: string; organization: string; email: string | null; access: GuestAccess; now: string },
): TradeResult {
  const name = input.name.trim();
  const organization = input.organization.trim();
  const email = input.email?.trim() || null;
  if (!name || name.length > 80 || !organization || organization.length > 80) {
    return { ok: false, error: 'Enter a name and an organization.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Enter a valid email, or leave it blank for a person already on Rheza.' };
  }
  if (record.participants.some((person) => person.name.toLowerCase() === name.toLowerCase() && person.organization.toLowerCase() === organization.toLowerCase())) {
    return { ok: false, error: 'That person is already on this trade.' };
  }
  const participant: TradeParticipant = {
    id: input.id,
    name,
    organization,
    email,
    access: input.access,
    addedAt: input.now,
  };
  const accessLabel = input.access === 'view_message_attach' ? 'view, message, and attach documents' : 'view and message';
  return {
    ok: true,
    record: appendMessage(
      { ...record, participants: [...record.participants, participant] },
      {
        id: `person-${input.id}`,
        kind: 'system',
        body: `${name} (${organization}) joined this trade and can ${accessLabel}. A guest cannot sign, accept, dispute, release, or see private funding.`,
        at: input.now,
      },
    ),
  };
}

function guestOnTrade(record: TradeRecord, participantId: string): TradeParticipant | null {
  return record.participants.find((person) => person.id === participantId) ?? null;
}

export function sendGuestText(
  record: TradeRecord,
  input: { participantId: string; body: string; id: string; now: string },
): TradeResult {
  const person = guestOnTrade(record, input.participantId);
  if (!person) {
    return { ok: false, error: 'That person is not on this trade.' };
  }
  const body = input.body.trim();
  if (!body) {
    return { ok: false, error: 'Write a message before sending.' };
  }
  if (body.length > MAX_TEXT) {
    return { ok: false, error: 'That message is too long.' };
  }
  return {
    ok: true,
    record: appendMessage(record, {
      id: input.id,
      kind: 'text',
      author: record.yourRole,
      participantId: person.id,
      body,
      at: input.now,
    }),
  };
}

export function attachGuestDocuments(
  record: TradeRecord,
  participantId: string,
  files: IncomingFile[],
  now: string,
): TradeResult {
  const person = guestOnTrade(record, participantId);
  if (!person) {
    return { ok: false, error: 'That person is not on this trade.' };
  }
  if (person.access !== 'view_message_attach') {
    return { ok: false, error: 'This guest can view and message. Attaching a document is a separate permission.' };
  }
  if (files.length === 0) {
    return { ok: false, error: 'Choose a file.' };
  }
  let next = record;
  for (const file of files) {
    if (!Number.isInteger(file.sizeBytes) || file.sizeBytes <= 0) {
      return { ok: false, error: `${sanitizeFileName(file.name)} is empty.` };
    }
    if (file.sizeBytes > MAX_DOCUMENT_BYTES) {
      return { ok: false, error: `${sanitizeFileName(file.name)} is larger than 8MB.` };
    }
    if (!isDocumentKind(file.kind)) {
      return { ok: false, error: 'Choose a document kind.' };
    }
    const name = sanitizeFileName(file.name);
    const document: TradeDocument = {
      id: file.id,
      name,
      kind: file.kind,
      mediaType: file.mediaType.trim().slice(0, 120) || 'application/octet-stream',
      sizeBytes: file.sizeBytes,
      addedBy: record.yourRole,
      addedByParticipantId: person.id,
      addedAt: now,
      milestoneId: file.milestoneId ?? null,
    };
    next = appendMessage(
      { ...next, documents: [...next.documents, document] },
      {
        id: file.messageId,
        kind: 'file',
        author: record.yourRole,
        participantId: person.id,
        documentId: file.id,
        name,
        at: now,
      },
    );
    next = appendMessage(next, {
      id: file.systemMessageId,
      kind: 'system',
      body: `${person.name} attached ${name}. A guest attachment is not a signature.`,
      at: now,
    });
  }
  return { ok: true, record: next };
}

export function agreeToLiftFreeze(record: TradeRecord, role: TradeRole, now: string): TradeResult {
  if (!record.frozenAt) {
    return { ok: false, error: 'This trade is not frozen.' };
  }
  const field = role === 'importer' ? 'freezeLiftImporterAt' : 'freezeLiftExporterAt';
  if (record[field]) {
    return { ok: false, error: 'You already agreed to lift the freeze.' };
  }
  const next: TradeRecord = { ...record, [field]: now };
  const both = Boolean(next.freezeLiftImporterAt && next.freezeLiftExporterAt);
  return {
    ok: true,
    record: appendMessage(
      both ? { ...next, frozenAt: null } : next,
      {
        id: `lift-${role}-${now}`,
        kind: 'system',
        body: both
          ? 'Both businesses agreed to lift the freeze. This is not an arbitrator decision and not a Safe transaction signature.'
          : `${companyName(record, role)} agreed to lift the freeze. It stays until the other business agrees, or an authorized arbitrator records a decision.`,
        at: now,
      },
    ),
  };
}

export function projectGuestTradeView(record: TradeRecord): TradeView {
  const view = projectTradeView(record, record.yourRole);
  return {
    ...view,
    preview: true,
    payments: [],
    finance:
      view.finance.kind === 'bridge'
        ? { kind: 'bridge', request: null, bookFunded: false }
        : { kind: 'factoring', request: null, earlyMilestoneIds: [] },
  };
}

export function recordFunding(
  record: TradeRecord,
  role: TradeRole,
  input: { id: string; amountCents: string; source: FundingSource; now: string },
): TradeResult {
  if (role !== 'importer') {
    return { ok: false, error: 'The importer records the funding.' };
  }
  if (record.frozenAt) {
    return { ok: false, error: 'The whole trade is frozen. Funding waits until the freeze is lifted.' };
  }
  if (!termsSigned(record) || record.escrowStatus === 'agreed') {
    return { ok: false, error: 'Both parties sign the terms before a payment is recorded.' };
  }
  if (record.escrowStatus !== 'awaiting_funds') {
    return { ok: false, error: 'This locked payment is no longer awaiting funds.' };
  }
  if (!CENTS.test(input.amountCents) || input.amountCents === '0') {
    return { ok: false, error: 'Enter an amount in USD, with up to 2 decimal places.' };
  }
  if (compareCents(input.amountCents, remainingCents(record)) > 0) {
    return { ok: false, error: 'That payment is above the amount still to record.' };
  }
  const payments = [
    ...record.payments,
    { id: input.id, amountCents: input.amountCents, source: input.source, recordedAt: input.now },
  ];
  const complete = sumCents(payments.map((payment) => payment.amountCents)) === record.amountCents;
  const next: TradeRecord = {
    ...record,
    payments,
    escrowStatus: complete ? 'funded' : 'awaiting_funds',
    fundedByFinance: record.fundedByFinance || input.source === 'finance',
  };
  return {
    ok: true,
    record: appendMessage(next, {
      id: `pay-${input.id}`,
      kind: 'system',
      body: complete ? 'The locked payment is fully recorded.' : `${partyLabel(role)} recorded a payment.`,
      at: input.now,
    }),
  };
}

export function markFunded(record: TradeRecord, role: TradeRole): TradeResult {
  return recordFunding(record, role, {
    id: `full-${record.id}`,
    amountCents: remainingCents(record),
    source: 'balance',
    now: record.createdAt,
  });
}

export function fundingDatePassed(record: TradeRecord, messageId: string, now: string): TradeResult {
  if (record.escrowStatus !== 'awaiting_funds') {
    return { ok: false, error: 'The funding date applies while the locked payment is still open.' };
  }
  return {
    ok: true,
    record: appendMessage(
      { ...record, escrowStatus: 'lapsed' },
      {
        id: messageId,
        kind: 'system',
        body: 'The funding date passed. Recorded payments return to the importer.',
        at: now,
      },
    ),
  };
}

export function attachEvidence(
  record: TradeRecord,
  milestoneId: string,
  messageId: string,
  now: string,
): TradeResult {
  if (record.frozenAt) {
    return { ok: false, error: 'The whole trade is frozen. Evidence waits until the freeze is lifted.' };
  }
  if (!record.documents.some((document) => document.milestoneId === milestoneId)) {
    return { ok: false, error: 'Attach the evidence to this milestone before submitting it for review.' };
  }
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'Evidence is recorded after the locked payment is complete.' };
  }
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone) {
    return { ok: false, error: 'That milestone is not on this trade.' };
  }
  if (milestone.taskStatus !== 'open') {
    return { ok: false, error: 'Evidence is already recorded on this milestone.' };
  }
  const windowEndsOn = addCalendarDays(now.slice(0, 10), milestone.disputeWindowDays);
  return {
    ok: true,
    record: appendMessage(
      mapMilestone(record, milestoneId, (item) => ({
        ...item,
        evidenceAt: now,
        windowEndsOn,
        taskStatus: 'window',
      })),
      {
        id: messageId,
        kind: 'system',
        body: `Evidence is recorded for ${milestone.title}.`,
        at: now,
      },
    ),
  };
}

export function passDisputeWindow(record: TradeRecord, milestoneId: string, messageId: string, now: string): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone || milestone.taskStatus !== 'window' || milestone.dispute) {
    return { ok: false, error: 'The dispute window is not open on this milestone.' };
  }
  return {
    ok: true,
    record: appendMessage(
      mapMilestone(record, milestoneId, (item) => ({ ...item, windowPassed: true })),
      {
        id: messageId,
        kind: 'system',
        body: `The dispute window passed on ${milestone.title}.`,
        at: now,
      },
    ),
  };
}

export function releaseMilestone(record: TradeRecord, milestoneId: string, messageId: string, now: string): TradeResult {
  if (record.frozenAt) {
    return { ok: false, error: 'The whole trade is frozen. A release waits until both businesses agree to lift it, or an authorized arbitrator records a decision.' };
  }
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'Release is recorded after the locked payment is complete.' };
  }
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone) {
    return { ok: false, error: 'That milestone is not on this trade.' };
  }
  if (!(milestone.taskStatus === 'window' && !milestone.dispute)) {
    return { ok: false, error: 'A milestone can be accepted while its review window is open and undisputed.' };
  }
  return {
    ok: true,
    record: appendMessage(
      closeIfSettled(mapMilestone(record, milestoneId, (item) => ({ ...item, taskStatus: 'released' }))),
      {
        id: messageId,
        kind: 'system',
        body: `${milestone.title} was accepted commercially. This does not confirm a Safe release and does not move funds.`,
        at: now,
      },
    ),
  };
}

export function markReleased(record: TradeRecord): TradeResult {
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'Release is recorded after the locked payment is complete.' };
  }
  const ready = record.milestones.every(
    (milestone) => milestoneSettled(milestone) || (milestone.taskStatus === 'window' && milestone.windowPassed && !milestone.dispute),
  );
  if (!ready) {
    return { ok: false, error: 'Each milestone is released after its dispute window passes with no dispute.' };
  }
  let next = record;
  for (const milestone of record.milestones) {
    if (milestoneSettled(milestone)) {
      continue;
    }
    const released = releaseMilestone(next, milestone.id, `rel-${milestone.id}`, record.createdAt);
    if (!released.ok) {
      return released;
    }
    next = released.record;
  }
  return { ok: true, record: next };
}

export function raiseDispute(
  record: TradeRecord,
  role: TradeRole,
  milestoneId: string,
  reason: string,
  messageId: string,
  now: string,
): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone || milestone.taskStatus !== 'window' || milestone.windowPassed) {
    return { ok: false, error: 'A dispute can be raised while the dispute window is open.' };
  }
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Enter a short reason for the dispute.' };
  }
  return {
    ok: true,
    record: appendMessage(
      mapMilestone(
        {
          ...record,
          frozenAt: now,
          freezeLiftImporterAt: null,
          freezeLiftExporterAt: null,
        },
        milestoneId,
        (item) => ({
        ...item,
        taskStatus: 'disputed',
        dispute: {
          reason: trimmed,
          raisedBy: role,
          raisedAt: now,
          debtorFeeAt: null,
          supplierFeeAt: null,
          ruling: null,
          supplierShareBps: null,
          ruledAt: null,
        },
      })),
      {
        id: messageId,
        kind: 'system',
        body: `A dispute was raised on ${milestone.title}. The whole trade is frozen in Rheza until both businesses agree to lift it, or an authorized arbitrator records a decision. This is not an on-chain lock.`,
        at: now,
      },
    ),
  };
}

export function recordReviewerFee(
  record: TradeRecord,
  role: TradeRole,
  milestoneId: string,
  now: string,
): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone?.dispute || milestone.taskStatus !== 'disputed') {
    return { ok: false, error: 'The reviewer fee is recorded on a disputed milestone.' };
  }
  const field = role === 'importer' ? 'debtorFeeAt' : 'supplierFeeAt';
  if (milestone.dispute[field]) {
    return { ok: false, error: 'You already recorded the reviewer fee.' };
  }
  return {
    ok: true,
    record: mapMilestone(record, milestoneId, (item) => ({
      ...item,
      dispute: item.dispute ? { ...item.dispute, [field]: now } : item.dispute,
    })),
  };
}

export function recordRuling(
  record: TradeRecord,
  milestoneId: string,
  ruling: RulingKind,
  supplierShareBps: number | null,
  messageId: string,
  now: string,
): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone?.dispute || milestone.taskStatus !== 'disputed') {
    return { ok: false, error: 'A ruling is recorded on a disputed milestone.' };
  }
  if (!milestone.dispute.debtorFeeAt || !milestone.dispute.supplierFeeAt) {
    return { ok: false, error: 'Both parties record the reviewer fee before a ruling.' };
  }
  if (ruling === 'split' && (!Number.isInteger(supplierShareBps) || (supplierShareBps ?? 0) <= 0 || (supplierShareBps ?? 0) >= 10000)) {
    return { ok: false, error: 'Enter the supplier share of this milestone.' };
  }
  return {
    ok: true,
    record: appendMessage(
      closeIfSettled(
        mapMilestone(
          { ...record, frozenAt: null, freezeLiftImporterAt: null, freezeLiftExporterAt: null },
          milestoneId,
          (item) => ({
          ...item,
          taskStatus: 'ruled',
          dispute: item.dispute
            ? {
                ...item.dispute,
                ruling,
                supplierShareBps: ruling === 'split' ? supplierShareBps : ruling === 'release' ? 10000 : 0,
                ruledAt: now,
              }
            : item.dispute,
        })),
      ),
      {
        id: messageId,
        kind: 'system',
        body: `An authorized arbitrator demonstration recorded an outcome on ${milestone.title}. This is not a commercial signature and not a Safe transaction signature. The trade freeze is lifted.`,
        at: now,
      },
    ),
  };
}

export function passDisputeCap(record: TradeRecord, milestoneId: string, messageId: string, now: string): TradeResult {
  const milestone = record.milestones.find((item) => item.id === milestoneId);
  if (!milestone || milestone.taskStatus !== 'disputed' || !milestone.dispute) {
    return { ok: false, error: 'The dispute cap applies to an open dispute.' };
  }
  const release = milestone.evidenceKind === 'acceptance';
  return {
    ok: true,
    record: appendMessage(
      closeIfSettled(
        mapMilestone(record, milestoneId, (item) => ({
          ...item,
          taskStatus: 'ruled',
          dispute: item.dispute
            ? {
                ...item.dispute,
                ruling: release ? 'release' : 'refund',
                supplierShareBps: release ? 10000 : 0,
                ruledAt: now,
              }
            : item.dispute,
        })),
      ),
      {
        id: messageId,
        kind: 'system',
        body: `The dispute cap passed on ${milestone.title}.`,
        at: now,
      },
    ),
  };
}

export function performanceDatePassed(record: TradeRecord, messageId: string, now: string): TradeResult {
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'The performance date applies after the locked payment is complete.' };
  }
  const next = closeIfSettled({
    ...record,
    milestones: record.milestones.map((milestone) =>
      milestone.taskStatus === 'open' ? { ...milestone, taskStatus: 'refunded' as const } : milestone,
    ),
  });
  return {
    ok: true,
    record: appendMessage(next, {
      id: messageId,
      kind: 'system',
      body: 'The performance date passed. Milestones without evidence return to the importer.',
      at: now,
    }),
  };
}

export function proposeAgreement(
  record: TradeRecord,
  role: TradeRole,
  input: { kind: PendingAgreement['kind']; performanceDate?: string; supplierShareBps?: number; now: string },
): TradeResult {
  if (record.escrowStatus !== 'funded' && record.escrowStatus !== 'awaiting_funds') {
    return { ok: false, error: 'That agreement is no longer available.' };
  }
  if (input.kind === 'extension') {
    if (!input.performanceDate || !DAY.test(input.performanceDate)) {
      return { ok: false, error: 'Enter the new performance date.' };
    }
  }
  if (input.kind === 'split') {
    const share = input.supplierShareBps ?? -1;
    if (!Number.isInteger(share) || share <= 0 || share >= 10000) {
      return { ok: false, error: 'Enter the supplier share of what is still locked.' };
    }
  }
  const agreement: PendingAgreement = {
    kind: input.kind,
    performanceDate: input.kind === 'extension' ? (input.performanceDate ?? null) : null,
    supplierShareBps: input.kind === 'split' ? (input.supplierShareBps ?? null) : null,
    debtorSignedAt: role === 'importer' ? input.now : null,
    supplierSignedAt: role === 'exporter' ? input.now : null,
  };
  return { ok: true, record: { ...record, pendingAgreement: agreement } };
}

export function signAgreement(record: TradeRecord, role: TradeRole, now: string): TradeResult {
  const agreement = record.pendingAgreement;
  if (!agreement) {
    return { ok: false, error: 'There is no agreement waiting for you.' };
  }
  const field = role === 'importer' ? 'debtorSignedAt' : 'supplierSignedAt';
  if (agreement[field]) {
    return { ok: false, error: 'You already signed this agreement.' };
  }
  const signed: PendingAgreement = { ...agreement, [field]: now };
  if (!signed.debtorSignedAt || !signed.supplierSignedAt) {
    return { ok: true, record: { ...record, pendingAgreement: signed } };
  }
  if (signed.kind === 'extension' && signed.performanceDate) {
    return {
      ok: true,
      record: appendMessage(
        { ...record, performanceDeadline: signed.performanceDate, pendingAgreement: null },
        {
          id: `agree-${now}`,
          kind: 'system',
          body: 'Both parties agreed a new performance date.',
          at: now,
        },
      ),
    };
  }
  if (signed.kind === 'cancel') {
    const next = closeIfSettled({
      ...record,
      pendingAgreement: null,
      milestones: record.milestones.map((milestone) =>
        milestoneSettled(milestone) ? milestone : { ...milestone, taskStatus: 'refunded' as const },
      ),
    });
    return {
      ok: true,
      record: appendMessage(next, {
        id: `cancel-${now}`,
        kind: 'system',
        body: 'Both parties agreed to end what is still locked.',
        at: now,
      }),
    };
  }
  const next = closeIfSettled({
    ...record,
    pendingAgreement: null,
    milestones: record.milestones.map((milestone) =>
      milestoneSettled(milestone)
        ? milestone
        : {
            ...milestone,
            taskStatus: 'ruled' as const,
            dispute: {
              reason: 'Agreed split',
              raisedBy: role,
              raisedAt: now,
              debtorFeeAt: now,
              supplierFeeAt: now,
              ruling: 'split' as const,
              supplierShareBps: signed.supplierShareBps,
              ruledAt: now,
            },
          },
    ),
  });
  return {
    ok: true,
    record: appendMessage(next, {
      id: `split-${now}`,
      kind: 'system',
      body: 'Both parties agreed how to split what is still locked.',
      at: now,
    }),
  };
}

export function markRefunded(record: TradeRecord): TradeResult {
  if (record.escrowStatus === 'released' || record.escrowStatus === 'refunded' || record.escrowStatus === 'closed' || record.escrowStatus === 'lapsed') {
    return { ok: false, error: 'This escrow is already closed.' };
  }
  return {
    ok: true,
    record: closeIfSettled({
      ...record,
      escrowStatus: 'refunded',
      milestones: record.milestones.map((milestone) =>
        milestoneSettled(milestone) ? milestone : { ...milestone, taskStatus: 'refunded' },
      ),
    }),
  };
}

export function noteBookFunding(record: TradeRecord, role: TradeRole): TradeResult {
  if (role !== 'importer') {
    return { ok: false, error: 'The importer records that the book funded this locked payment.' };
  }
  if (!termsSigned(record)) {
    return { ok: false, error: 'Both parties sign the terms first.' };
  }
  return { ok: true, record: { ...record, fundedByFinance: true } };
}

export function assignEarlyPayment(record: TradeRecord, role: TradeRole, milestoneIds: string[]): TradeResult {
  if (role !== 'exporter') {
    return { ok: false, error: 'The supplier takes early payment.' };
  }
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'Early payment follows a completed locked payment.' };
  }
  const chosen = record.milestones.filter((milestone) => milestoneIds.includes(milestone.id));
  if (chosen.length === 0 || chosen.some((milestone) => !shipmentEvidenced(milestone))) {
    return { ok: false, error: 'Choose milestones that already have shipment evidence.' };
  }
  return {
    ok: true,
    record: {
      ...record,
      milestones: record.milestones.map((milestone) =>
        milestoneIds.includes(milestone.id) ? { ...milestone, assignedToFinance: true } : milestone,
      ),
    },
  };
}

export function requestBridge(
  record: TradeRecord,
  role: TradeRole,
  input: { amountCents: string; tenorDays: TenorDays; now: string },
): TradeResult {
  if (role !== 'importer') {
    return { ok: false, error: 'Bridge finance is requested by the importer.' };
  }
  if (record.bridge) {
    return { ok: false, error: 'Bridge finance is already requested on this trade.' };
  }
  if (!CENTS.test(input.amountCents)) {
    return { ok: false, error: 'Enter an amount in USD, with up to 2 decimal places.' };
  }
  if (!isTenorDays(input.tenorDays)) {
    return { ok: false, error: 'Choose 30, 60, or 90 days.' };
  }
  if (compareCents(input.amountCents, record.amountCents) > 0) {
    return { ok: false, error: 'The bridge amount is above the trade amount.' };
  }
  return {
    ok: true,
    record: {
      ...record,
      bridge: {
        amountCents: input.amountCents,
        tenorDays: input.tenorDays,
        requestedAt: input.now,
      },
    },
  };
}

export function requestFactoring(
  record: TradeRecord,
  role: TradeRole,
  input: { invoiceAmountCents: string; advanceAmountCents: string; now: string },
): TradeResult {
  if (role !== 'exporter') {
    return { ok: false, error: 'Invoice finance is requested by the exporter.' };
  }
  if (record.factoring) {
    return { ok: false, error: 'Invoice finance is already requested on this trade.' };
  }
  if (!CENTS.test(input.invoiceAmountCents) || !CENTS.test(input.advanceAmountCents)) {
    return { ok: false, error: 'Enter an amount in USD, with up to 2 decimal places.' };
  }
  if (compareCents(input.advanceAmountCents, input.invoiceAmountCents) > 0) {
    return { ok: false, error: 'The advance is above the invoice amount.' };
  }
  return {
    ok: true,
    record: {
      ...record,
      factoring: {
        invoiceAmountCents: input.invoiceAmountCents,
        advanceAmountCents: input.advanceAmountCents,
        requestedAt: input.now,
      },
    },
  };
}

function appendMessage(record: TradeRecord, message: ChatMessage): TradeRecord {
  return { ...record, messages: [...record.messages, message] };
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f]/g, '').trim() ?? '';
  const cleaned = base.slice(0, 180);
  return cleaned.length > 0 ? cleaned : 'Untitled';
}

function isDocumentKind(value: string): value is DocumentKind {
  return (DOCUMENT_KINDS as readonly string[]).includes(value);
}

export function isTenorDays(value: number): value is TenorDays {
  return value === 30 || value === 60 || value === 90;
}

function isEvidenceKind(value: unknown): value is EvidenceKind {
  return value === 'bill_of_lading' || value === 'shipment' || value === 'inspection' || value === 'delivery' || value === 'acceptance';
}

function isReviewerKind(value: unknown): value is ReviewerKind {
  return value === 'inspector' || value === 'lawyer' || value === 'institution';
}

function isFeeBearer(value: unknown): value is FeeBearer {
  return value === 'supplier' || value === 'debtor' || value === 'split';
}

function isTaskStatus(value: unknown): value is MilestoneTaskStatus {
  return (
    value === 'open' ||
    value === 'window' ||
    value === 'disputed' ||
    value === 'released' ||
    value === 'refunded' ||
    value === 'ruled'
  );
}
