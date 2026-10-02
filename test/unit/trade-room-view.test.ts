import { describe, expect, it } from 'vitest';

import { SEED_TRADES } from '../../dashboard/lib/trades/fixtures.ts';
import {
  authorDisplayName,
  compareCents,
  createTrade,
  formatUsdFromCents,
  guessDocumentKind,
  parseUsdToCents,
  projectTradeView,
  requestBridge,
  requestFactoring,
  sendText,
  shareDocuments,
  sharedThreadText,
  signMilestone,
  removeDocument,
  tradeListItem,
} from '../../dashboard/lib/trades/model.ts';
import { sampleInvoicePdfBytes } from '../../dashboard/lib/trades/sample-files.ts';

const FINANCE_WORD = /\b(bridge|factoring|finance|financed|advance|tenor|vault|pool|usdc|wallet|safe)\b/i;

function blank() {
  const created = createTrade({
    id: 't1',
    reference: 'RH-1',
    goods: 'Cocoa',
    amountCents: '100000',
    yourRole: 'importer',
    counterpartyName: 'Harbour',
    milestones: [{ id: 'ms1', title: 'Order agreed' }],
    now: '2026-09-30T12:00:00.000Z',
  });
  if (!created.ok) {
    throw new Error(created.error);
  }
  return created.record;
}

describe('usd cents', () => {
  it('parses dollars and cents without floating point', () => {
    expect(parseUsdToCents('10.5')).toBe('1050');
    expect(parseUsdToCents('10.50')).toBe('1050');
    expect(parseUsdToCents('10')).toBe('1000');
    expect(parseUsdToCents('0.50')).toBe('50');
    expect(parseUsdToCents('0')).toBeNull();
    expect(parseUsdToCents('1.234')).toBeNull();
    expect(parseUsdToCents('10.')).toBeNull();
  });

  it('formats cents with two decimal places', () => {
    expect(formatUsdFromCents('1050')).toBe('10.50');
    expect(formatUsdFromCents('18600000')).toBe('186,000.00');
    expect(formatUsdFromCents('50')).toBe('0.50');
  });

  it('compares integer cent strings by length then digits', () => {
    expect(compareCents('999', '1000')).toBe(-1);
    expect(compareCents('1000', '1000')).toBe(0);
    expect(compareCents('1001', '1000')).toBe(1);
  });
});

describe('projectTradeView', () => {
  it('keeps the thread and folder identical and hides the other finance', () => {
    for (const trade of SEED_TRADES) {
      const importer = projectTradeView(trade, 'importer');
      const exporter = projectTradeView(trade, 'exporter');
      expect(importer.messages).toEqual(exporter.messages);
      expect(importer.documents).toEqual(exporter.documents);
      expect(importer.milestones).toEqual(exporter.milestones);
      expect(sharedThreadText(trade)).not.toMatch(FINANCE_WORD);
      expect(JSON.stringify(importer.finance)).not.toMatch(/advance/i);
      expect(JSON.stringify(exporter.finance)).not.toMatch(/tenor/i);
    }

    const cocoa = SEED_TRADES[0]!;
    expect(projectTradeView(cocoa, 'importer').finance).toMatchObject({
      kind: 'bridge',
      request: { tenorDays: 60 },
    });
    expect(projectTradeView(cocoa, 'exporter').finance.kind).toBe('factoring');
    expect(projectTradeView(cocoa, 'importer').preview).toBe(false);
    expect(projectTradeView(cocoa, 'exporter').preview).toBe(true);

    const textiles = SEED_TRADES[1]!;
    expect(projectTradeView(textiles, 'importer').finance).toEqual({ kind: 'bridge', request: null });
    expect(projectTradeView(textiles, 'exporter').finance.kind).toBe('factoring');
    expect(tradeListItem(textiles).yourFinanceRequested).toBe(true);
    expect(tradeListItem(cocoa).yourFinanceRequested).toBe(true);
    expect(tradeListItem(cocoa).lastMessage).toBe('The importer signed Shipment booked.');
  });

  it('names the viewer as you and leaves stored messages unchanged', () => {
    const trade = SEED_TRADES[0]!;
    expect(authorDisplayName(trade, 'importer', 'importer')).toBe('You');
    expect(authorDisplayName(trade, 'importer', 'exporter')).toBe('Harbour Export Co.');
    expect(authorDisplayName(trade, 'exporter', 'exporter')).toBe('You');
    expect(authorDisplayName(trade, 'exporter', 'importer')).toBe('Importer');
    const before = sharedThreadText(trade);
    projectTradeView(trade, 'exporter');
    expect(sharedThreadText(trade)).toBe(before);
  });
});

describe('trade actions', () => {
  it('does not write finance into the thread', () => {
    const record = blank();
    const bridged = requestBridge(record, 'importer', {
      amountCents: '50000',
      tenorDays: 30,
      now: '2026-09-30T12:05:00.000Z',
    });
    expect(bridged.ok).toBe(true);
    if (!bridged.ok) {
      return;
    }
    expect(bridged.record.messages).toEqual([]);
    expect(sharedThreadText(bridged.record)).toBe('');
    const factored = requestFactoring(bridged.record, 'exporter', {
      invoiceAmountCents: '100000',
      advanceAmountCents: '80000',
      now: '2026-09-30T12:06:00.000Z',
    });
    expect(factored.ok).toBe(true);
    if (!factored.ok) {
      return;
    }
    expect(factored.record.messages).toEqual([]);
    expect(factored.record.bridge?.amountCents).toBe('50000');
    expect(factored.record.factoring?.advanceAmountCents).toBe('80000');
    expect(projectTradeView(factored.record, 'importer').finance.kind).toBe('bridge');
    expect(projectTradeView(factored.record, 'exporter').finance.kind).toBe('factoring');
  });

  it('rejects a bridge above the trade and a request from the wrong side', () => {
    const record = blank();
    const high = requestBridge(record, 'importer', {
      amountCents: '100001',
      tenorDays: 60,
      now: '2026-09-30T12:05:00.000Z',
    });
    expect(high.ok).toBe(false);
    const wrongSide = requestBridge(record, 'exporter', {
      amountCents: '1000',
      tenorDays: 60,
      now: '2026-09-30T12:05:00.000Z',
    });
    expect(wrongSide.ok).toBe(false);
  });

  it('shares a file with both parties and records a system line without finance wording', () => {
    const shared = shareDocuments(
      blank(),
      'exporter',
      [
        {
          id: 'doc1',
          messageId: 'msg1',
          systemMessageId: 'sys1',
          name: 'Invoice-1.pdf',
          kind: 'invoice',
          mediaType: 'application/pdf',
          sizeBytes: 1200,
        },
      ],
      '2026-09-30T12:10:00.000Z',
    );
    expect(shared.ok).toBe(true);
    if (!shared.ok) {
      return;
    }
    expect(shared.record.documents).toHaveLength(1);
    expect(projectTradeView(shared.record, 'importer').documents).toEqual(
      projectTradeView(shared.record, 'exporter').documents,
    );
    expect(sharedThreadText(shared.record)).toContain('Invoice-1.pdf');
    expect(sharedThreadText(shared.record)).toContain('The exporter added Invoice-1.pdf.');
    expect(sharedThreadText(shared.record)).not.toMatch(FINANCE_WORD);
    const removed = removeDocument(shared.record, 'importer', 'doc1', 'sys2', '2026-09-30T12:11:00.000Z');
    expect(removed.ok).toBe(false);
    const gone = removeDocument(shared.record, 'exporter', 'doc1', 'sys2', '2026-09-30T12:11:00.000Z');
    expect(gone.ok).toBe(true);
    if (gone.ok) {
      expect(gone.record.documents).toHaveLength(0);
      expect(sharedThreadText(gone.record)).toContain('The exporter removed Invoice-1.pdf.');
    }
  });

  it('rejects an oversized file and signs a milestone into the thread', () => {
    const oversized = shareDocuments(
      blank(),
      'importer',
      [
        {
          id: 'doc1',
          messageId: 'msg1',
          systemMessageId: 'sys1',
          name: 'scan.pdf',
          kind: 'other',
          mediaType: 'application/pdf',
          sizeBytes: 8 * 1024 * 1024 + 1,
        },
      ],
      '2026-09-30T12:10:00.000Z',
    );
    expect(oversized.ok).toBe(false);
    const signed = signMilestone(blank(), 'importer', 'ms1', 'sys1', '2026-09-30T12:12:00.000Z');
    expect(signed.ok).toBe(true);
    if (!signed.ok) {
      return;
    }
    expect(signed.record.milestones[0]?.importerSignedAt).toBe('2026-09-30T12:12:00.000Z');
    expect(sharedThreadText(signed.record)).toBe('The importer signed Order agreed.');
    const again = signMilestone(signed.record, 'importer', 'ms1', 'sys2', '2026-09-30T12:13:00.000Z');
    expect(again.ok).toBe(false);
    const sent = sendText(signed.record, {
      role: 'exporter',
      body: '   Noted.   ',
      id: 'm1',
      now: '2026-09-30T12:14:00.000Z',
    });
    expect(sent.ok).toBe(true);
    if (sent.ok) {
      expect(sent.record.messages.at(-1)).toMatchObject({ kind: 'text', body: 'Noted.' });
    }
  });

  it('guesses a kind from the file name', () => {
    expect(guessDocumentKind('Invoice-9.pdf')).toBe('invoice');
    expect(guessDocumentKind('Bill-of-lading.png')).toBe('bill_of_lading');
    expect(guessDocumentKind('notes.txt')).toBe('other');
  });
});

describe('sample invoice pdf', () => {
  it('is a pdf document with a title and a trailer', () => {
    const bytes = sampleInvoicePdfBytes('Invoice RH-24091');
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(Invoice RH-24091)');
    expect(text).toContain('%%EOF');
    expect(text).toContain('startxref');
  });
});
