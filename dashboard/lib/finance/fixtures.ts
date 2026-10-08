import { payableFeeCents, requiredChecks, sampleFeeCents, type Facility, type FinanceBook } from './model';

function facility(
  input: Omit<Facility, 'feeCents' | 'collectedCents' | 'tenorDays' | 'tradeId' | 'checks'> & { collectedCents?: string },
): Facility {
  return {
    ...input,
    feeCents: sampleFeeCents(input.advanceCents, input.phase),
    collectedCents: input.collectedCents ?? '0',
    tenorDays: 60,
    tradeId: null,
    checks: requiredChecks(input.phase).map((key) => ({ key, done: input.status !== 'proposed' })),
  };
}

export const SEED_FINANCE_BOOK: FinanceBook = {
  collateralCents: '10000000',
  supplierLimitCents: '25000000',
  buyerLimitCents: '40000000',
  tier: 'Established',
  advanceRateBps: 8500,
  ledgers: [
    { id: 'ledger-atlas', buyerName: 'Atlas Imports', openInvoiceCents: '12000000' },
    { id: 'ledger-northern', buyerName: 'Northern Mining', openInvoiceCents: '8000000' },
    { id: 'ledger-cape', buyerName: 'Cape Cocoa Co', openInvoiceCents: '4000000' },
    { id: 'ledger-westfield', buyerName: 'Westfield Mills', openInvoiceCents: '5000000' },
  ],
  facilities: [
    facility({
      id: 'fac-atlas',
      ledgerId: 'ledger-atlas',
      reference: 'FIN-ATL',
      phase: 'receivable',
      status: 'repaying',
      advanceCents: '3000000',
      dueOn: '2026-11-03',
      updatedAt: '2026-09-12T10:00:00.000Z',
    }),
    facility({
      id: 'fac-cape',
      ledgerId: 'ledger-cape',
      reference: 'FIN-CAPE',
      phase: 'pre_shipment',
      status: 'proposed',
      advanceCents: '1500000',
      dueOn: '2026-12-12',
      updatedAt: '2026-10-01T10:00:00.000Z',
    }),
    facility({
      id: 'fac-westfield',
      ledgerId: 'ledger-westfield',
      reference: 'FIN-WEST',
      phase: 'receivable',
      status: 'late',
      advanceCents: '2000000',
      dueOn: '2026-09-15',
      updatedAt: '2026-09-20T10:00:00.000Z',
    }),
  ],
  payables: [
    {
      id: 'pay-cedar',
      supplierName: 'Cedar Textiles',
      reference: 'INV-441',
      invoiceCents: '5000000',
      feeCents: payableFeeCents('5000000'),
      dueOn: '2026-12-01',
      status: 'approved',
      approvedAt: '2026-10-02T10:00:00.000Z',
    },
  ],
};
