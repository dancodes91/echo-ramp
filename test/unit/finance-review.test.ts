import { describe, expect, it } from 'vitest';

import { SEED_FINANCE_BOOK } from '../../dashboard/lib/finance/fixtures.ts';
import {
  approvePayable,
  markShipped,
  payableFeeCents,
  projectFinanceView,
  recordDraw,
  requestFacility,
  sampleFeeCents,
  tickCheck,
  type FinanceBook,
} from '../../dashboard/lib/finance/model.ts';

const SUPPLIER_WORD = /\b(advance|facility|funded|draw)\b/i;

function book(limit = '15000'): FinanceBook {
  return {
    collateralCents: '10000',
    supplierLimitCents: limit,
    buyerLimitCents: '50000',
    tier: 'New',
    advanceRateBps: 8500,
    ledgers: [
      { id: 'l1', buyerName: 'Atlas', openInvoiceCents: '20000' },
      { id: 'l2', buyerName: 'Northern', openInvoiceCents: '20000' },
    ],
    facilities: [],
    payables: [],
  };
}

describe('projectFinanceView', () => {
  it('hides supplier facilities from the buyer', () => {
    const buyer = projectFinanceView(SEED_FINANCE_BOOK, 'buyer');
    const supplier = projectFinanceView(SEED_FINANCE_BOOK, 'supplier');

    expect(buyer.facilities).toEqual([]);
    expect(buyer.ledgers).toEqual([]);
    expect(buyer.supplierLimitCents).toBeNull();
    expect(buyer.supplierInUseCents).toBeNull();
    expect(buyer.advanceRateBps).toBeNull();
    expect(JSON.stringify(buyer)).not.toMatch(SUPPLIER_WORD);
    expect(buyer.payables).toHaveLength(SEED_FINANCE_BOOK.payables.length);
    expect(supplier.facilities.map((facility) => facility.id)).toEqual(
      SEED_FINANCE_BOOK.facilities.map((facility) => facility.id),
    );
    expect(supplier.ledgers.find((ledger) => ledger.id === 'ledger-northern')?.facilityId).toBeNull();
    expect(supplier.ledgers.find((ledger) => ledger.id === 'ledger-atlas')?.fundedCents).not.toBe('0');
  });
});

describe('requestFacility', () => {
  it('rejects a draw above the supplier limit', () => {
    const result = requestFacility(book(), {
      id: 'new',
      ledgerId: 'l1',
      phase: 'pre_shipment',
      advanceCents: '15001',
      dueOn: '2026-12-01',
      now: '2026-10-05T12:00:00.000Z',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/supplier limit/);
    }
  });

  it('updates the same buyer instead of opening a second facility', () => {
    const first = requestFacility(book(), {
      id: 'first',
      ledgerId: 'l1',
      phase: 'pre_shipment',
      advanceCents: '10000',
      dueOn: '2026-12-01',
      now: '2026-10-05T12:00:00.000Z',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const second = requestFacility(first.book, {
      id: 'second',
      ledgerId: 'l1',
      phase: 'receivable',
      advanceCents: '12000',
      dueOn: '2026-12-15',
      now: '2026-10-06T12:00:00.000Z',
    });
    expect(second.ok).toBe(true);
    if (!second.ok) {
      return;
    }
    expect(second.book.facilities).toHaveLength(1);
    expect(second.book.facilities[0]?.id).toBe('first');
    expect(second.book.facilities[0]?.advanceCents).toBe('12000');
    expect(second.book.facilities[0]?.phase).toBe('receivable');
    expect(first.book.facilities[0]?.feeCents).toBe(sampleFeeCents('10000', 'pre_shipment'));
    expect(second.book.facilities[0]?.feeCents).toBe(sampleFeeCents('12000', 'receivable'));
    expect(sampleFeeCents('10000', 'pre_shipment')).not.toBe(sampleFeeCents('10000', 'receivable'));
  });

  it('does not add a facility when the buyer approves an invoice', () => {
    const result = approvePayable(book(), {
      id: 'pay-1',
      supplierName: 'Cedar Textiles',
      reference: 'INV-1',
      invoiceCents: '4000',
      dueOn: '2026-12-01',
      now: '2026-10-05T12:00:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.book.facilities).toEqual([]);
    expect(result.book.payables).toHaveLength(1);
    expect(projectFinanceView(result.book, 'buyer').payables[0]?.reference).toBe('INV-1');
    expect(result.book.payables[0]?.feeCents).toBe(payableFeeCents('4000'));
    expect(payableFeeCents('4000')).not.toBe(sampleFeeCents('4000', 'receivable'));
  });

  it('converts the same before-shipment draw after the goods ship, and the buyer still does not see it', () => {
    const opened = requestFacility(book(), {
      id: 'ship-1',
      ledgerId: 'l1',
      phase: 'pre_shipment',
      advanceCents: '10000',
      dueOn: '2026-12-01',
      now: '2026-10-05T12:00:00.000Z',
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) {
      return;
    }
    const purchase = tickCheck(opened.book, 'ship-1', 'purchase_order', '2026-10-05T12:01:00.000Z');
    expect(purchase.ok).toBe(true);
    if (!purchase.ok) {
      return;
    }
    const account = tickCheck(purchase.book, 'ship-1', 'collection_account', '2026-10-05T12:02:00.000Z');
    expect(account.ok).toBe(true);
    if (!account.ok) {
      return;
    }
    expect(account.book.facilities[0]?.status).toBe('ready');
    const drawn = recordDraw(account.book, 'ship-1', '2026-10-05T12:03:00.000Z');
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) {
      return;
    }
    const shipped = markShipped(drawn.book, 'ship-1', '2026-10-06T12:00:00.000Z');
    expect(shipped.ok).toBe(true);
    if (!shipped.ok) {
      return;
    }
    expect(shipped.book.facilities).toHaveLength(1);
    expect(shipped.book.facilities[0]?.id).toBe('ship-1');
    expect(shipped.book.facilities[0]?.phase).toBe('receivable');
    expect(projectFinanceView(shipped.book, 'buyer').facilities).toEqual([]);
    expect(JSON.stringify(projectFinanceView(shipped.book, 'buyer'))).not.toMatch(SUPPLIER_WORD);
  });
});
