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

export type EscrowStatus = 'awaiting_funds' | 'funded' | 'released' | 'refunded';

export type Milestone = {
  id: string;
  title: string;
  amountCents: string;
  importerSignedAt: string | null;
  exporterSignedAt: string | null;
};

export type TextMessage = {
  id: string;
  kind: 'text';
  author: TradeRole;
  body: string;
  at: string;
};

export type FileMessage = {
  id: string;
  kind: 'file';
  author: TradeRole;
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

export type TradeDocument = {
  id: string;
  name: string;
  kind: DocumentKind;
  mediaType: string;
  sizeBytes: number;
  addedBy: TradeRole;
  addedAt: string;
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
  reviewerName: string;
  fundingDeadline: string;
  performanceDeadline: string;
  escrowStatus: EscrowStatus;
  milestones: Milestone[];
  messages: ChatMessage[];
  documents: TradeDocument[];
  bridge: BridgeRequest | null;
  factoring: FactoringRequest | null;
  createdAt: string;
};

export type TradeFinanceView =
  | { kind: 'bridge'; request: BridgeRequest | null }
  | { kind: 'factoring'; request: FactoringRequest | null };

export type TradeView = {
  id: string;
  reference: string;
  goods: string;
  amountCents: string;
  yourRole: TradeRole;
  viewingAs: TradeRole;
  preview: boolean;
  counterpartyName: string;
  correspondentName: string;
  reviewerName: string;
  fundingDeadline: string;
  performanceDeadline: string;
  escrowStatus: EscrowStatus;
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
};

export const ESCROW_STATUS_LABEL: Record<EscrowStatus, string> = {
  awaiting_funds: 'Awaiting funds',
  funded: 'Funded',
  released: 'Released',
  refunded: 'Refunded',
};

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
  trade: { yourRole: TradeRole; counterpartyName: string },
  viewingAs: TradeRole,
  author: TradeRole,
): string {
  if (author === viewingAs) {
    return 'You';
  }
  if (author === trade.yourRole) {
    return roleLabel(trade.yourRole);
  }
  return trade.counterpartyName;
}

export function correspondentName(record: TradeRecord, viewingAs: TradeRole): string {
  if (viewingAs === record.yourRole) {
    return record.counterpartyName;
  }
  return roleLabel(record.yourRole);
}

export function projectTradeView(record: TradeRecord, role: TradeRole): TradeView {
  const finance: TradeFinanceView =
    role === 'importer'
      ? { kind: 'bridge', request: record.bridge ? { ...record.bridge } : null }
      : { kind: 'factoring', request: record.factoring ? { ...record.factoring } : null };

  return {
    id: record.id,
    reference: record.reference,
    goods: record.goods,
    amountCents: record.amountCents,
    yourRole: record.yourRole,
    viewingAs: role,
    preview: role !== record.yourRole,
    counterpartyName: record.counterpartyName,
    correspondentName: correspondentName(record, role),
    reviewerName: record.reviewerName,
    fundingDeadline: record.fundingDeadline,
    performanceDeadline: record.performanceDeadline,
    escrowStatus: record.escrowStatus,
    milestones: record.milestones.map((milestone) => ({ ...milestone })),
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
    milestonesComplete: record.milestones.filter(
      (milestone) => milestone.importerSignedAt && milestone.exporterSignedAt,
    ).length,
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

/** Fills escrow fields on a trade saved before those fields existed. */
export function withEscrowDefaults(record: TradeRecord): TradeRecord {
  const missingAmount = record.milestones.some((milestone) => !CENTS.test(milestone.amountCents ?? ''));
  const split = missingAmount ? splitEvenCents(record.amountCents, record.milestones.length) : [];
  return {
    ...record,
    reviewerName: record.reviewerName?.trim() || 'Independent reviewer',
    fundingDeadline: record.fundingDeadline ?? '',
    performanceDeadline: record.performanceDeadline ?? '',
    escrowStatus: record.escrowStatus ?? 'awaiting_funds',
    milestones: record.milestones.map((milestone, index) => ({
      ...milestone,
      amountCents: CENTS.test(milestone.amountCents ?? '') ? milestone.amountCents : (split[index] ?? '0'),
    })),
  };
}

export function createTrade(input: {
  id: string;
  reference: string;
  goods: string;
  amountCents: string;
  yourRole: TradeRole;
  counterpartyName: string;
  reviewerName: string;
  fundingDeadline: string;
  performanceDeadline: string;
  milestones: { id: string; title: string; amountCents: string }[];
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
    }))
    .filter((milestone) => milestone.title.length > 0)
    .map((milestone) => ({
      ...milestone,
      title: milestone.title.slice(0, 80),
      importerSignedAt: null,
      exporterSignedAt: null,
    }));
  if (milestones.length === 0) {
    return { ok: false, error: 'Add at least one milestone.' };
  }
  if (milestones.some((milestone) => !CENTS.test(milestone.amountCents) || BigInt(milestone.amountCents) === 0n)) {
    return { ok: false, error: 'Enter an amount for each milestone.' };
  }
  const amountCents = input.amountCents.replace(/^0+(?=\d)/, '');
  const normalizedMilestones = milestones.map((milestone) => ({
    ...milestone,
    amountCents: BigInt(milestone.amountCents).toString(),
  }));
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
      reviewerName,
      fundingDeadline: input.fundingDeadline,
      performanceDeadline: input.performanceDeadline,
      escrowStatus: 'awaiting_funds',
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
      addedAt: now,
    };
    next = {
      ...next,
      documents: [...next.documents, document],
    };
    next = appendMessage(next, {
      id: file.messageId,
      kind: 'file',
      author: role,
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
        body: `${partyLabel(role)} signed ${milestone.title}.`,
        at: now,
      },
    ),
  };
}

export function markFunded(record: TradeRecord, role: TradeRole): TradeResult {
  if (role !== 'importer') {
    return { ok: false, error: 'The importer records that the escrow is funded.' };
  }
  if (record.escrowStatus !== 'awaiting_funds') {
    return { ok: false, error: 'This escrow is no longer awaiting funds.' };
  }
  return { ok: true, record: { ...record, escrowStatus: 'funded' } };
}

export function markReleased(record: TradeRecord): TradeResult {
  if (record.escrowStatus !== 'funded') {
    return { ok: false, error: 'Release is recorded after the escrow is funded.' };
  }
  if (!allMilestonesSigned(record)) {
    return { ok: false, error: 'Both parties sign every milestone before release.' };
  }
  return { ok: true, record: { ...record, escrowStatus: 'released' } };
}

export function markRefunded(record: TradeRecord): TradeResult {
  if (record.escrowStatus === 'released' || record.escrowStatus === 'refunded') {
    return { ok: false, error: 'This escrow is already closed.' };
  }
  return { ok: true, record: { ...record, escrowStatus: 'refunded' } };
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
