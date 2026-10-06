/**
 * Member finance book for review screens.
 * Amounts are integer USD cents. The buyer projection never includes a supplier facility.
 */

import { compareCents } from '../trades/model';

export type FinanceRole = 'supplier' | 'buyer';

export type FinanceTier = 'New' | 'Established' | 'Anchor';

export type DealPhase = 'pre_shipment' | 'receivable';

export type DealStatus =
  | 'proposed'
  | 'cover_approved'
  | 'ready'
  | 'paid_out'
  | 'repaying'
  | 'late'
  | 'closed';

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
};
/** Sample only. Buyer invoices are a separate price from either draw. */
export const SAMPLE_PAYABLE_FEE_BPS = 240;
export const SAMPLE_ADVANCE_RATE_BPS = 8500;

export const DEAL_STATUSES: readonly DealStatus[] = [
  'proposed',
  'cover_approved',
  'ready',
  'paid_out',
  'repaying',
  'closed',
];

export const DEAL_STATUS_LABEL: Record<DealStatus, string> = {
  proposed: 'Proposed',
  cover_approved: 'Cover approved',
  ready: 'Ready',
  paid_out: 'Paid out',
  repaying: 'Repaying',
  late: 'Late',
  closed: 'Closed',
};

export const PHASE_LABEL: Record<DealPhase, string> = {
  pre_shipment: 'Before shipment',
  receivable: 'After shipment',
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

export function supplierInUseCents(book: FinanceBook, exceptFacilityId?: string): string {
  return book.facilities
    .filter((facility) => facility.status !== 'closed' && facility.id !== exceptFacilityId)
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
      facilities: [],
      payables: book.payables.map((payable) => ({ ...payable })),
    };
  }

  const ledgers = book.ledgers.map((ledger) => {
    const facility = book.facilities.find((item) => item.ledgerId === ledger.id) ?? null;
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
    facilities: book.facilities.map((facility) => ({ ...facility })),
    payables: book.payables.map((payable) => ({ ...payable })),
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

  const existing = book.facilities.find((facility) => facility.ledgerId === ledger.id) ?? null;
  const inUse = supplierInUseCents(book, existing?.id);
  if (compareCents(addCents(inUse, input.advanceCents), book.supplierLimitCents) > 0) {
    return { ok: false, error: 'That draw is above the supplier limit.' };
  }
  if (input.phase === 'receivable' && compareCents(input.advanceCents, availableCents(book, ledger)) > 0) {
    return { ok: false, error: 'That draw is above what this buyer’s invoices can support.' };
  }

  const next: Facility = {
    id: existing?.id ?? input.id,
    ledgerId: ledger.id,
    reference: existing?.reference ?? `FIN-${input.id.slice(0, 4).toUpperCase()}`,
    phase: input.phase,
    status: existing && existing.status !== 'closed' ? existing.status : 'proposed',
    advanceCents: input.advanceCents,
    feeCents: sampleFeeCents(input.advanceCents, input.phase),
    dueOn: input.dueOn,
    collectedCents: existing?.collectedCents ?? '0',
    updatedAt: input.now,
  };

  const facilities = existing
    ? book.facilities.map((facility) => (facility.id === existing.id ? next : facility))
    : [...book.facilities, next];

  return { ok: true, book: { ...book, facilities } };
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
