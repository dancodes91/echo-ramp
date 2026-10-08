/**
 * Member finance book for review screens.
 * Amounts are integer USD cents. The buyer projection never includes a supplier facility.
 */

import { compareCents } from '../trades/model';

export type FinanceRole = 'supplier' | 'buyer';

export type FinanceTier = 'New' | 'Established' | 'Anchor';

export type DealPhase = 'pre_shipment' | 'receivable' | 'debtor_early' | 'escrow_early';

export type DealStatus =
  | 'proposed'
  | 'ready'
  | 'paid_out'
  | 'repaying'
  | 'late'
  | 'closed'
  | 'defaulted';

export type CheckKey = 'purchase_order' | 'invoice' | 'shipment' | 'inspection' | 'collection_account';

export type FinanceTenor = 30 | 60 | 90 | 180;

export type CheckItem = {
  key: CheckKey;
  done: boolean;
};

export type PayableStatus = 'approved' | 'due' | 'paid';

export type BuyerLedger = {
  id: string;
  buyerName: string;
  openInvoiceCents: string;
};

export type Facility = {
  id: string;
  ledgerId: string;
  reference: string;
  phase: DealPhase;
  status: DealStatus;
  advanceCents: string;
  feeCents: string;
  dueOn: string;
  collectedCents: string;
  tenorDays: FinanceTenor;
  tradeId: string | null;
  checks: CheckItem[];
  updatedAt: string;
};

export type Payable = {
  id: string;
  supplierName: string;
  reference: string;
  invoiceCents: string;
  feeCents: string;
  dueOn: string;
  status: PayableStatus;
  approvedAt: string;
};

export type FinanceBook = {
  collateralCents: string;
  supplierLimitCents: string;
  buyerLimitCents: string;
  tier: FinanceTier;
  advanceRateBps: number;
  ledgers: BuyerLedger[];
  facilities: Facility[];
  payables: Payable[];
};

export type LedgerView = {
  id: string;
  buyerName: string;
  openInvoiceCents: string;
  availableCents: string;
  fundedCents: string;
  facilityId: string | null;
};

export type FinanceView = {
  viewingAs: FinanceRole;
  collateralCents: string;
  supplierLimitCents: string | null;
  buyerLimitCents: string;
  supplierInUseCents: string | null;
  buyerInUseCents: string;
  tier: FinanceTier;
  advanceRateBps: number | null;
  ledgers: LedgerView[];
  facilities: Facility[];
  payables: Payable[];
};

export type FinanceResult = { ok: true; book: FinanceBook } | { ok: false; error: string };

/** Sample only. Before shipment is the higher risk, so it costs more. */
export const SAMPLE_DRAW_FEE_BPS: Record<DealPhase, number> = {
  pre_shipment: 360,
  receivable: 180,
  debtor_early: 240,
  escrow_early: 120,
};
/** Sample only. Buyer invoices are a separate price from either draw. */
export const SAMPLE_PAYABLE_FEE_BPS = 240;
export const SAMPLE_ADVANCE_RATE_BPS = 8500;

export const DEAL_STATUSES: readonly DealStatus[] = [
  'proposed',
  'ready',
  'paid_out',
  'repaying',
  'closed',
];

export const DEAL_STATUS_LABEL: Record<DealStatus, string> = {
  proposed: 'Proposed',
  ready: 'Ready',
  paid_out: 'Drawn',
  repaying: 'Repaying',
  late: 'Late',
  closed: 'Closed',
  defaulted: 'Defaulted',
};

export const PHASE_LABEL: Record<DealPhase, string> = {
  pre_shipment: 'Before shipment',
  receivable: 'After shipment',
  debtor_early: 'Pay a supplier early',
  escrow_early: 'Early payment on a locked trade',
};

export const CHECK_LABEL: Record<CheckKey, string> = {
  purchase_order: 'Purchase order',
  invoice: 'Invoice',
  shipment: 'Bill of lading or shipment note',
  inspection: 'Inspection',
  collection_account: 'Collection account confirmed',
};

export const COLLECTION_ORDER = [
  'The advance is repaid first.',
  'The fee is paid next.',
  'Anything left goes to the supplier.',
] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CENTS = /^\d+$/;

export function applyBps(cents: string, bps: number): string {
  if (!CENTS.test(cents) || !Number.isInteger(bps) || bps < 0) {
    return '0';
  }
  return ((BigInt(cents) * BigInt(bps)) / 10000n).toString();
}

export function addCents(left: string, right: string): string {
  return (BigInt(left) + BigInt(right)).toString();
}

export function subtractCents(left: string, right: string): string {
  const result = BigInt(left) - BigInt(right);
  return result > 0n ? result.toString() : '0';
}

export function formatSamplePercent(bps: number): string {
  const padded = String(bps).padStart(3, '0');
  const whole = padded.slice(0, -2).replace(/^0+(?=\d)/, '') || '0';
  return `${whole}.${padded.slice(-2)}%`;
}

export function sampleFeeCents(amountCents: string, phase: DealPhase): string {
  return applyBps(amountCents, SAMPLE_DRAW_FEE_BPS[phase]);
}

export function payableFeeCents(amountCents: string): string {
  return applyBps(amountCents, SAMPLE_PAYABLE_FEE_BPS);
}

export function fundedCents(facility: Facility): string {
  return subtractCents(addCents(facility.advanceCents, facility.feeCents), facility.collectedCents);
}

export function supplierPhase(phase: DealPhase): boolean {
  return phase === 'pre_shipment' || phase === 'receivable' || phase === 'escrow_early';
}

export function feeTakenOffAdvance(phase: DealPhase): boolean {
  return supplierPhase(phase);
}

export function requiredChecks(phase: DealPhase): CheckKey[] {
  if (phase === 'pre_shipment' || phase === 'debtor_early') {
    return ['purchase_order', 'collection_account'];
  }
  if (phase === 'escrow_early') {
    return ['shipment', 'collection_account'];
  }
  return ['purchase_order', 'invoice', 'shipment', 'inspection', 'collection_account'];
}

export function amountOwed(facility: Facility): string {
  if (feeTakenOffAdvance(facility.phase)) {
    return facility.advanceCents;
  }
  return addCents(facility.advanceCents, facility.feeCents);
}

export function sampleFeeBps(phase: DealPhase, tenor: FinanceTenor = 60): number {
  const base = SAMPLE_DRAW_FEE_BPS[phase];
  const scale = tenor === 30 ? 80 : tenor === 60 ? 100 : tenor === 90 ? 120 : 150;
  return Math.round((base * scale) / 100);
}

export function sampleFeeFor(amountCents: string, phase: DealPhase, tenor: FinanceTenor = 60): string {
  return applyBps(amountCents, sampleFeeBps(phase, tenor));
}

export function checksComplete(facility: Facility): boolean {
  const required = new Set(requiredChecks(facility.phase));
  return [...required].every((key) => facility.checks.some((item) => item.key === key && item.done));
}

export function supplierInUseCents(book: FinanceBook, exceptFacilityId?: string): string {
  return book.facilities
    .filter(
      (facility) =>
        supplierPhase(facility.phase) &&
        facility.status !== 'closed' &&
        facility.status !== 'defaulted' &&
        facility.id !== exceptFacilityId,
    )
    .reduce((sum, facility) => addCents(sum, facility.advanceCents), '0');
}

export function buyerInUseCents(book: FinanceBook): string {
  return book.payables
    .filter((payable) => payable.status !== 'paid')
    .reduce((sum, payable) => addCents(sum, addCents(payable.invoiceCents, payable.feeCents)), '0');
}

export function availableCents(book: FinanceBook, ledger: BuyerLedger): string {
  return applyBps(ledger.openInvoiceCents, book.advanceRateBps);
}

export function projectFinanceView(book: FinanceBook, role: FinanceRole): FinanceView {
  const buyerSide = buyerInUseCents(book);
  if (role === 'buyer') {
    return {
      viewingAs: 'buyer',
      collateralCents: book.collateralCents,
      supplierLimitCents: null,
      buyerLimitCents: book.buyerLimitCents,
      supplierInUseCents: null,
      buyerInUseCents: buyerSide,
      tier: book.tier,
      advanceRateBps: null,
      ledgers: [],
      facilities: book.facilities
        .filter((facility) => !supplierPhase(facility.phase))
        .map((facility) => ({ ...facility, checks: facility.checks.map((item) => ({ ...item })) })),
      payables: book.payables.map((payable) => ({ ...payable })),
    };
  }

  const ledgers = book.ledgers.map((ledger) => {
    const facility = book.facilities.find((item) => item.ledgerId === ledger.id && supplierPhase(item.phase)) ?? null;
    return {
      id: ledger.id,
      buyerName: ledger.buyerName,
      openInvoiceCents: ledger.openInvoiceCents,
      availableCents: availableCents(book, ledger),
      fundedCents: facility && facility.status !== 'closed' ? fundedCents(facility) : '0',
      facilityId: facility?.id ?? null,
    };
  });

  return {
    viewingAs: 'supplier',
    collateralCents: book.collateralCents,
    supplierLimitCents: book.supplierLimitCents,
    buyerLimitCents: book.buyerLimitCents,
    supplierInUseCents: supplierInUseCents(book),
    buyerInUseCents: buyerSide,
    tier: book.tier,
    advanceRateBps: book.advanceRateBps,
    ledgers,
    facilities: book.facilities
      .filter((facility) => supplierPhase(facility.phase))
      .map((facility) => ({ ...facility, checks: facility.checks.map((item) => ({ ...item })) })),
    payables: book.payables.map((payable) => ({ ...payable })),
  };
}

function blankChecks(phase: DealPhase, previous: CheckItem[] = []): CheckItem[] {
  return requiredChecks(phase).map((key) => ({
    key,
    done: previous.find((item) => item.key === key)?.done === true,
  }));
}

function isFinanceTenor(value: unknown): value is FinanceTenor {
  return value === 30 || value === 60 || value === 90 || value === 180;
}

export function withFinanceDefaults(book: FinanceBook): FinanceBook {
  return {
    ...book,
    facilities: book.facilities.map((facility) => {
      const phase = facility.phase ?? 'receivable';
      const status = facility.status === ('cover_approved' as DealStatus) ? 'ready' : facility.status;
      const previous = Array.isArray(facility.checks) ? facility.checks : [];
      const checks =
        previous.length > 0
          ? blankChecks(phase, previous)
          : blankChecks(phase).map((item) => ({ ...item, done: status !== 'proposed' }));
      return {
        ...facility,
        phase,
        status,
        tenorDays: isFinanceTenor(facility.tenorDays) ? facility.tenorDays : 60,
        tradeId: facility.tradeId ?? null,
        checks,
      };
    }),
  };
}

export function requestFacility(
  book: FinanceBook,
  input: {
    id: string;
    ledgerId: string;
    phase: DealPhase;
    advanceCents: string;
    dueOn: string;
    tenorDays?: FinanceTenor;
    now: string;
  },
): FinanceResult {
  const ledger = book.ledgers.find((item) => item.id === input.ledgerId);
  if (!ledger) {
    return { ok: false, error: 'Choose a buyer.' };
  }
  if (!CENTS.test(input.advanceCents) || input.advanceCents === '0') {
    return { ok: false, error: 'Enter an amount.' };
  }
  if (!DAY.test(input.dueOn)) {
    return { ok: false, error: 'Enter a due date.' };
  }

  const existing =
    book.facilities.find(
      (facility) =>
        facility.ledgerId === ledger.id &&
        (supplierPhase(input.phase) ? supplierPhase(facility.phase) : facility.phase === input.phase),
    ) ?? null;
  const tenorDays = input.tenorDays ?? existing?.tenorDays ?? 60;
  const feeCents = sampleFeeFor(input.advanceCents, input.phase, tenorDays);
  if (supplierPhase(input.phase)) {
    const inUse = supplierInUseCents(book, existing?.id);
    if (compareCents(addCents(inUse, input.advanceCents), book.supplierLimitCents) > 0) {
      return { ok: false, error: 'That draw is above the supplier limit.' };
    }
    if (input.phase === 'receivable' && compareCents(input.advanceCents, availableCents(book, ledger)) > 0) {
      return { ok: false, error: 'That draw is above what this buyer’s invoices can support.' };
    }
  } else {
    const nextDue = addCents(buyerInUseCents(book), addCents(input.advanceCents, feeCents));
    if (compareCents(nextDue, book.buyerLimitCents) > 0) {
      return { ok: false, error: 'That draw is above the buyer limit.' };
    }
  }

  const next: Facility = {
    id: existing?.id ?? input.id,
    ledgerId: ledger.id,
    reference: existing?.reference ?? `FIN-${input.id.slice(0, 4).toUpperCase()}`,
    phase: input.phase,
    status: existing && existing.status !== 'closed' && existing.status !== 'defaulted' ? existing.status : 'proposed',
    advanceCents: input.advanceCents,
    feeCents,
    dueOn: input.dueOn,
    collectedCents: existing?.collectedCents ?? '0',
    tenorDays,
    tradeId: existing?.tradeId ?? null,
    checks: blankChecks(input.phase, existing?.checks),
    updatedAt: input.now,
  };

  const facilities = existing
    ? book.facilities.map((facility) => (facility.id === existing.id ? next : facility))
    : [...book.facilities, next];

  return { ok: true, book: { ...book, facilities } };
}

function replaceFacility(book: FinanceBook, next: Facility): FinanceBook {
  return { ...book, facilities: book.facilities.map((facility) => (facility.id === next.id ? next : facility)) };
}

export function tickCheck(book: FinanceBook, facilityId: string, key: CheckKey, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility) {
    return { ok: false, error: 'This deal is not in the book.' };
  }
  if (!requiredChecks(facility.phase).includes(key)) {
    return { ok: false, error: 'That item is not on this deal.' };
  }
  const checks = facility.checks.map((item) => (item.key === key ? { ...item, done: true } : item));
  const next: Facility = { ...facility, checks, updatedAt: now };
  if (facility.status === 'proposed' && checksComplete(next)) {
    next.status = 'ready';
  }
  return { ok: true, book: replaceFacility(book, next) };
}

export function recordDraw(book: FinanceBook, facilityId: string, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility) {
    return { ok: false, error: 'This deal is not in the book.' };
  }
  if (facility.status !== 'ready' || !checksComplete(facility)) {
    return { ok: false, error: 'Complete the checklist before recording the draw.' };
  }
  return { ok: true, book: replaceFacility(book, { ...facility, status: 'paid_out', updatedAt: now }) };
}

export function recordCollection(book: FinanceBook, facilityId: string, amountCents: string, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility) {
    return { ok: false, error: 'This deal is not in the book.' };
  }
  if (facility.status !== 'paid_out' && facility.status !== 'repaying' && facility.status !== 'late') {
    return { ok: false, error: 'A payment is recorded after the draw.' };
  }
  if (!CENTS.test(amountCents) || amountCents === '0') {
    return { ok: false, error: 'Enter an amount.' };
  }
  const owed = amountOwed(facility);
  const collected = addCents(facility.collectedCents, amountCents);
  if (compareCents(collected, owed) > 0) {
    return { ok: false, error: 'That payment is above what is still owed.' };
  }
  const cleared = collected === owed;
  return {
    ok: true,
    book: replaceFacility(book, {
      ...facility,
      collectedCents: collected,
      status: cleared ? 'closed' : facility.status === 'late' ? 'late' : 'repaying',
      updatedAt: now,
    }),
  };
}

export function markDuePassed(book: FinanceBook, facilityId: string, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility || (facility.status !== 'paid_out' && facility.status !== 'repaying')) {
    return { ok: false, error: 'The due date applies while the draw is still open.' };
  }
  return { ok: true, book: replaceFacility(book, { ...facility, status: 'late', updatedAt: now }) };
}

export function recordDefault(book: FinanceBook, facilityId: string, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility || facility.status === 'closed' || facility.status === 'proposed' || facility.status === 'ready') {
    return { ok: false, error: 'A default is recorded after the draw.' };
  }
  return { ok: true, book: replaceFacility(book, { ...facility, status: 'defaulted', updatedAt: now }) };
}

export function markShipped(book: FinanceBook, facilityId: string, now: string): FinanceResult {
  const facility = book.facilities.find((item) => item.id === facilityId);
  if (!facility || facility.phase !== 'pre_shipment') {
    return { ok: false, error: 'Goods are marked shipped on a before-shipment draw.' };
  }
  const checks = blankChecks('receivable', facility.checks).map((item) =>
    item.key === 'shipment' ? { ...item, done: true } : item,
  );
  const drafted: Facility = { ...facility, phase: 'receivable', checks, feeCents: sampleFeeFor(facility.advanceCents, 'receivable', facility.tenorDays), updatedAt: now };
  if (facility.status === 'proposed' || facility.status === 'ready') {
    drafted.status = checksComplete(drafted) ? 'ready' : 'proposed';
  }
  return { ok: true, book: replaceFacility(book, drafted) };
}

export function openLinkedDraw(
  book: FinanceBook,
  input: {
    id: string;
    phase: 'debtor_early' | 'escrow_early';
    counterpartyName: string;
    amountCents: string;
    tradeId: string;
    dueOn: string;
    now: string;
  },
): FinanceResult {
  const existing = book.facilities.find((facility) => facility.tradeId === input.tradeId && facility.phase === input.phase);
  if (existing) {
    return { ok: true, book };
  }
  if (!CENTS.test(input.amountCents) || input.amountCents === '0') {
    return { ok: false, error: 'Enter an amount.' };
  }
  const name = input.counterpartyName.trim() || 'Counterparty';
  const ledger = book.ledgers.find((item) => item.buyerName === name) ?? {
    id: `ledger-${input.id}`,
    buyerName: name,
    openInvoiceCents: input.amountCents,
  };
  const tenorDays: FinanceTenor = 60;
  const feeCents = sampleFeeFor(input.amountCents, input.phase, tenorDays);
  if (supplierPhase(input.phase)) {
    if (compareCents(addCents(supplierInUseCents(book), input.amountCents), book.supplierLimitCents) > 0) {
      return { ok: false, error: 'That draw is above the supplier limit.' };
    }
  } else if (compareCents(addCents(buyerInUseCents(book), addCents(input.amountCents, feeCents)), book.buyerLimitCents) > 0) {
    return { ok: false, error: 'That draw is above the buyer limit.' };
  }
  const ledgers = book.ledgers.some((item) => item.id === ledger.id) ? book.ledgers : [...book.ledgers, ledger];
  const facility: Facility = {
    id: input.id,
    ledgerId: ledger.id,
    reference: `FIN-${input.id.slice(0, 4).toUpperCase()}`,
    phase: input.phase,
    status: 'paid_out',
    advanceCents: input.amountCents,
    feeCents,
    dueOn: input.dueOn,
    collectedCents: '0',
    tenorDays,
    tradeId: input.tradeId,
    checks: blankChecks(input.phase).map((item) => ({ ...item, done: true })),
    updatedAt: input.now,
  };
  return { ok: true, book: { ...book, ledgers, facilities: [...book.facilities, facility] } };
}

export function approvePayable(
  book: FinanceBook,
  input: {
    id: string;
    supplierName: string;
    reference: string;
    invoiceCents: string;
    dueOn: string;
    now: string;
  },
): FinanceResult {
  const supplierName = input.supplierName.trim();
  const reference = input.reference.trim();
  if (!supplierName || !reference) {
    return { ok: false, error: 'Enter the supplier and the invoice reference.' };
  }
  if (!CENTS.test(input.invoiceCents) || input.invoiceCents === '0') {
    return { ok: false, error: 'Enter an amount.' };
  }
  if (!DAY.test(input.dueOn)) {
    return { ok: false, error: 'Enter a due date.' };
  }

  const feeCents = payableFeeCents(input.invoiceCents);
  const nextDue = addCents(addCents(buyerInUseCents(book), input.invoiceCents), feeCents);
  if (compareCents(nextDue, book.buyerLimitCents) > 0) {
    return { ok: false, error: 'That invoice is above the buyer limit.' };
  }

  const payable: Payable = {
    id: input.id,
    supplierName,
    reference,
    invoiceCents: input.invoiceCents,
    feeCents,
    dueOn: input.dueOn,
    status: 'approved',
    approvedAt: input.now,
  };

  return { ok: true, book: { ...book, payables: [...book.payables, payable] } };
}

function isCents(value: unknown): value is string {
  return typeof value === 'string' && CENTS.test(value);
}

export function isFinanceBook(value: unknown): value is FinanceBook {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const book = value as FinanceBook;
  return (
    isCents(book.collateralCents) &&
    isCents(book.supplierLimitCents) &&
    isCents(book.buyerLimitCents) &&
    (book.tier === 'New' || book.tier === 'Established' || book.tier === 'Anchor') &&
    Number.isInteger(book.advanceRateBps) &&
    Array.isArray(book.ledgers) &&
    Array.isArray(book.facilities) &&
    Array.isArray(book.payables)
  );
}
