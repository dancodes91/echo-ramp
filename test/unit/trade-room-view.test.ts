import { describe, expect, it } from 'vitest';

import { SEED_TRADES } from '../../dashboard/lib/trades/fixtures.ts';
import {
  authorDisplayName,
  compareCents,
  createTrade,
  formatUsdFromCents,
  guessDocumentKind,
  attachEvidence,
  fundingDatePassed,
  markRefunded,
  passDisputeWindow,
  parseUsdToCents,
  performanceDatePassed,
  projectTradeView,
  raiseDispute,
  recordFunding,
  recordReviewerFee,
  recordRuling,
  releaseMilestone,
  requestBridge,
  requestFactoring,
  sendText,
  shareDocuments,
  sharedThreadText,
  signMilestone,
  signTerms,
  splitEvenCents,
  sumCents,
  removeDocument,
  tradeListItem,
  withEscrowDefaults,
  type TradeRecord,
} from '../../dashboard/lib/trades/model.ts';
import { tradePathway } from '../../dashboard/lib/trades/pathway.ts';
import { sampleInvoicePdfBytes } from '../../dashboard/lib/trades/sample-files.ts';

const FINANCE_WORD = /\b(bridge|factoring|finance|financed|advance|tenor|vault|pool|usdc|wallet|safe)\b/i;

function blank() {
  const created = createTrade({
    id: 't1',
    reference: 'RH-1',
    goods: 'Cocoa',
    amountCents: '1000000',
    yourRole: 'importer',
    counterpartyName: 'Harbour',
    reviewerName: 'Independent reviewer',
    fundingDeadline: '2026-10-15',
    performanceDeadline: '2026-12-01',
    milestones: [{ id: 'ms1', title: 'Order agreed', amountCents: '1000000' }],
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
    expect(projectTradeView(textiles, 'importer').finance).toEqual({ kind: 'bridge', request: null, bookFunded: false });
    expect(projectTradeView(textiles, 'exporter').finance.kind).toBe('factoring');
    expect(tradeListItem(textiles).yourFinanceRequested).toBe(true);
    expect(tradeListItem(cocoa).yourFinanceRequested).toBe(true);
    expect(tradeListItem(cocoa).lastMessage).toBe('The importer signed Shipment booked.');
    expect(sumCents(cocoa.milestones.map((milestone) => milestone.amountCents))).toBe(cocoa.amountCents);
    const other = projectTradeView(cocoa, 'exporter');
    expect(other.reviewerName).toBe('Mara Okonkwo');
    expect(other.escrowStatus).toBe('awaiting_funds');
    expect(other).not.toHaveProperty('bridge');
    expect(other).not.toHaveProperty('factoring');
    expect(JSON.stringify(other)).not.toMatch(/"tenorDays"/);
  });

  it('names the viewer as you and leaves stored messages unchanged', () => {
    const trade = SEED_TRADES[0]!;
    expect(authorDisplayName(trade, 'importer', 'importer')).toBe('You');
    expect(authorDisplayName(trade, 'importer', 'exporter')).toBe('Harbour Export Co.');
    expect(authorDisplayName(trade, 'exporter', 'exporter')).toBe('You');
    expect(authorDisplayName(trade, 'exporter', 'importer')).toBe('Debtor');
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
      amountCents: '1000001',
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
    expect(sharedThreadText(shared.record)).toContain('The supplier added Invoice-1.pdf.');
    expect(sharedThreadText(shared.record)).not.toMatch(FINANCE_WORD);
    const removed = removeDocument(shared.record, 'importer', 'doc1', 'sys2', '2026-09-30T12:11:00.000Z');
    expect(removed.ok).toBe(false);
    const gone = removeDocument(shared.record, 'exporter', 'doc1', 'sys2', '2026-09-30T12:11:00.000Z');
    expect(gone.ok).toBe(true);
    if (gone.ok) {
      expect(gone.record.documents).toHaveLength(0);
      expect(sharedThreadText(gone.record)).toContain('The supplier removed Invoice-1.pdf.');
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
    expect(sharedThreadText(signed.record)).toBe('The debtor signed Order agreed.');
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

describe('escrow fields', () => {
  it('puts any remainder on the last milestone and rejects a split that does not add up', () => {
    expect(splitEvenCents('100', 3)).toEqual(['33', '33', '34']);
    const bad = createTrade({
      id: 't2',
      reference: 'RH-2',
      goods: 'Cocoa',
      amountCents: '1000000',
      yourRole: 'importer',
      counterpartyName: 'Harbour',
      reviewerName: 'Independent reviewer',
      fundingDeadline: '2026-10-15',
      performanceDeadline: '2026-12-01',
      milestones: [
        { id: 'a', title: 'One', amountCents: '400000' },
        { id: 'b', title: 'Two', amountCents: '400000' },
      ],
      now: '2026-09-30T12:00:00.000Z',
    });
    expect(bad.ok).toBe(false);
    const good = createTrade({
      id: 't3',
      reference: 'RH-3',
      goods: 'Cocoa',
      amountCents: '1000000',
      yourRole: 'importer',
      counterpartyName: 'Harbour',
      reviewerName: 'Independent reviewer',
      fundingDeadline: '2026-10-15',
      performanceDeadline: '2026-12-01',
      milestones: [
        { id: 'a', title: 'One', amountCents: '333333' },
        { id: 'b', title: 'Two', amountCents: '333333' },
        { id: 'c', title: 'Three', amountCents: '333334' },
      ],
      now: '2026-09-30T12:00:00.000Z',
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(sumCents(good.record.milestones.map((milestone) => milestone.amountCents))).toBe('1000000');
    }
  });

  it('keeps a partial payment short of funded, freezes one milestone, and refunds only milestones without evidence', () => {
    const created = createTrade({
      id: 't4',
      reference: 'RH-4',
      goods: 'Cocoa',
      amountCents: '1000000',
      yourRole: 'importer',
      counterpartyName: 'Harbour',
      reviewerName: 'Independent reviewer',
      fundingDeadline: '2026-10-15',
      performanceDeadline: '2026-12-01',
      milestones: [
        { id: 'ship', title: 'Goods shipped', amountCents: '500000', evidenceKind: 'shipment' },
        { id: 'accept', title: 'Accepted', amountCents: '500000', evidenceKind: 'acceptance' },
      ],
      now: '2026-09-30T12:00:00.000Z',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const debtor = signTerms(created.record, 'importer', '2026-09-30T12:01:00.000Z');
    expect(debtor.ok).toBe(true);
    if (!debtor.ok) {
      return;
    }
    expect(debtor.record.escrowStatus).toBe('agreed');
    const both = signTerms(debtor.record, 'exporter', '2026-09-30T12:02:00.000Z');
    expect(both.ok).toBe(true);
    if (!both.ok) {
      return;
    }
    const partial = recordFunding(both.record, 'importer', {
      id: 'pay-1',
      amountCents: '100',
      source: 'balance',
      now: '2026-09-30T12:03:00.000Z',
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) {
      return;
    }
    expect(partial.record.escrowStatus).toBe('awaiting_funds');
    const funded = recordFunding(partial.record, 'importer', {
      id: 'pay-2',
      amountCents: '999900',
      source: 'finance',
      now: '2026-09-30T12:04:00.000Z',
    });
    expect(funded.ok).toBe(true);
    if (!funded.ok) {
      return;
    }
    expect(funded.record.escrowStatus).toBe('funded');
    expect(sharedThreadText(funded.record)).not.toMatch(FINANCE_WORD);
    expect(projectTradeView(funded.record, 'exporter').payments.every((payment) => payment.source !== 'finance')).toBe(true);
    expect(projectTradeView(funded.record, 'importer').finance).toMatchObject({ kind: 'bridge', bookFunded: true });
    expect(JSON.stringify(projectTradeView(funded.record, 'exporter').finance)).not.toMatch(/tenorDays|bookFunded/);
    const evidenced = attachEvidence(funded.record, 'ship', 'ev1', '2026-09-30T12:05:00.000Z');
    expect(evidenced.ok).toBe(true);
    if (!evidenced.ok) {
      return;
    }
    const disputed = raiseDispute(evidenced.record, 'exporter', 'ship', 'Short shipment', 'd1', '2026-09-30T12:06:00.000Z');
    expect(disputed.ok).toBe(true);
    if (!disputed.ok) {
      return;
    }
    expect(disputed.record.milestones.find((milestone) => milestone.id === 'ship')?.taskStatus).toBe('disputed');
    expect(disputed.record.milestones.find((milestone) => milestone.id === 'accept')?.taskStatus).toBe('open');
    const passed = performanceDatePassed(disputed.record, 'perf', '2026-12-02T12:00:00.000Z');
    expect(passed.ok).toBe(true);
    if (!passed.ok) {
      return;
    }
    expect(passed.record.milestones.find((milestone) => milestone.id === 'ship')?.taskStatus).toBe('disputed');
    expect(passed.record.milestones.find((milestone) => milestone.id === 'accept')?.taskStatus).toBe('refunded');
    expect(sharedThreadText(passed.record)).not.toMatch(FINANCE_WORD);
    const refunded = markRefunded(funded.record);
    expect(refunded.ok).toBe(true);
    if (refunded.ok) {
      expect(refunded.record.escrowStatus).toBe('refunded');
    }
  });

  it('fills reviewer, status, deadlines, and an even split on an older saved trade', () => {
    const saved = structuredClone(blank()) as TradeRecord;
    delete (saved as Partial<TradeRecord>).reviewerName;
    delete (saved as Partial<TradeRecord>).fundingDeadline;
    delete (saved as Partial<TradeRecord>).performanceDeadline;
    delete (saved as Partial<TradeRecord>).escrowStatus;
    saved.messages = [{ id: 'keep', kind: 'text', author: 'importer', body: 'Still here', at: '2026-09-30T12:01:00.000Z' }];
    for (const milestone of saved.milestones) {
      delete (milestone as { amountCents?: string }).amountCents;
    }
    const filled = withEscrowDefaults(saved);
    expect(filled.reviewerName).toBe('Independent reviewer');
    expect(filled.fundingDeadline).toBe('');
    expect(filled.performanceDeadline).toBe('');
    expect(filled.escrowStatus).toBe('awaiting_funds');
    expect(filled.milestones[0]?.amountCents).toBe('1000000');
    expect(filled.messages).toEqual(saved.messages);
    expect(projectTradeView(filled, 'exporter')).not.toHaveProperty('bridge');
  });
});

function take(result: { ok: true; record: TradeRecord } | { ok: false; error: string }): TradeRecord {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.record;
}

const NOW = '2026-10-02T12:00:00.000Z';

describe('trade pathway', () => {
  it('moves from terms to funds only after both sides sign', () => {
    const open = blank();
    const yours = tradePathway(projectTradeView(open, 'importer'));
    expect(yours.currentId).toBe('terms');
    expect(yours.steps[0]?.actionLabel).toBe('Sign the terms');
    const one = take(signTerms(open, 'importer', NOW));
    const waiting = tradePathway(projectTradeView(one, 'importer'));
    expect(waiting.currentId).toBe('terms');
    expect(waiting.steps[0]?.action).toBeNull();
    expect(waiting.actorLine).toContain('Waiting for the exporter');
    const both = take(signTerms(one, 'exporter', NOW));
    const funds = tradePathway(projectTradeView(both, 'importer'));
    expect(funds.currentId).toBe('funds');
    expect(funds.placeLine).toContain('Funds');
  });

  it('keeps a partial payment on funds and completes funds when the remainder is recorded', () => {
    let record = structuredClone(SEED_TRADES[0]);
    const before = tradePathway(projectTradeView(record, 'importer'));
    const exporter = tradePathway(projectTradeView(record, 'exporter'));
    expect(before.currentId).toBe('funds');
    expect(before.steps.find((step) => step.id === 'funds')?.action).toBe('pay');
    expect(exporter.steps.find((step) => step.id === 'funds')?.action).toBeNull();
    expect(exporter.actorLine).toContain('Waiting for the importer');
    record = take(recordFunding(record, 'importer', { id: 'p1', amountCents: '1000000', source: 'bank', now: NOW }));
    const partial = tradePathway(projectTradeView(record, 'importer'));
    expect(partial.currentId).toBe('funds');
    expect(partial.actorLine).toContain('176,000.00');
    record = take(recordFunding(record, 'importer', { id: 'p2', amountCents: '17600000', source: 'bank', now: NOW }));
    const funded = tradePathway(projectTradeView(record, 'importer'));
    expect(funded.steps.find((step) => step.id === 'funds')?.tone).toBe('completed');
    expect(funded.currentId).toBe(record.milestones[0]?.id);
  });

  it('shows a review window, then a dispute in the warning state, without calling either party the arbitrator', () => {
    let record = structuredClone(SEED_TRADES[0]);
    record = take(recordFunding(record, 'importer', { id: 'full', amountCents: record.amountCents, source: 'bank', now: NOW }));
    const milestoneId = record.milestones[0]?.id ?? '';
    record = take(attachEvidence(record, milestoneId, 'ev', NOW));
    const window = tradePathway(projectTradeView(record, 'importer'));
    expect(window.steps.find((step) => step.id === milestoneId)?.label).toBe('Review window');
    expect(window.steps.find((step) => step.id === milestoneId)?.action).toBeNull();
    record = take(raiseDispute(record, 'exporter', milestoneId, 'The goods were short.', 'd1', NOW));
    const disputed = tradePathway(projectTradeView(record, 'importer'));
    expect(disputed.currentId).toBe(milestoneId);
    expect(disputed.steps.find((step) => step.id === milestoneId)?.tone).toBe('disputed');
    record = take(recordReviewerFee(record, 'importer', milestoneId, NOW));
    record = take(recordReviewerFee(record, 'exporter', milestoneId, NOW));
    const ready = tradePathway(projectTradeView(record, 'exporter'));
    const step = ready.steps.find((item) => item.id === milestoneId);
    expect(step?.actionLabel).toBe('Record demo decision');
    expect(step?.detail).toContain('not an independent ruling');
    expect(step?.detail).toContain('not an arbitrator');
    const refunded = take(recordRuling(record, milestoneId, 'refund', null, 'rule', NOW));
    const refundStep = tradePathway(projectTradeView(refunded, 'importer')).steps.find((item) => item.id === milestoneId);
    expect(refundStep?.tone).not.toBe('completed');
    expect(refundStep?.label).toBe('Refunded by decision');
    const released = take(recordRuling(record, milestoneId, 'release', null, 'rule2', NOW));
    const releaseStep = tradePathway(projectTradeView(released, 'importer')).steps.find((item) => item.id === milestoneId);
    expect(releaseStep?.tone).toBe('completed');
    expect(releaseStep?.label).toBe('Released by decision');
  });

  it('releases a milestone after the window and makes the next milestone current', () => {
    let record = structuredClone(SEED_TRADES[0]);
    record = take(recordFunding(record, 'importer', { id: 'full', amountCents: record.amountCents, source: 'bank', now: NOW }));
    const first = record.milestones[0]?.id ?? '';
    const second = record.milestones[1]?.id ?? '';
    record = take(attachEvidence(record, first, 'ev', NOW));
    record = take(passDisputeWindow(record, first, 'win', NOW));
    expect(tradePathway(projectTradeView(record, 'importer')).steps.find((step) => step.id === first)?.action).toBe('release');
    record = take(releaseMilestone(record, first, 'rel', NOW));
    const next = tradePathway(projectTradeView(record, 'importer'));
    expect(next.steps.find((step) => step.id === first)?.tone).toBe('completed');
    expect(next.currentId).toBe(second);
    const inspected = next.steps.find((step) => step.id === first);
    expect(inspected?.action).toBeNull();
  });

  it('stops a lapsed trade on funds and offers no later milestone action', () => {
    const record = take(fundingDatePassed(structuredClone(SEED_TRADES[0]), 'lapse', NOW));
    const path = tradePathway(projectTradeView(record, 'importer'));
    expect(path.placeLine).toBe('Lapsed');
    expect(path.currentId).toBeNull();
    expect(path.steps.find((step) => step.id === 'funds')?.tone).toBe('lapsed');
    expect(path.steps.filter((step) => step.action != null)).toEqual([]);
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
