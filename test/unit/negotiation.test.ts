import { describe, expect, it } from 'vitest';

import { hashTermsBody, parseTermsBody, tradeSafeSignerSet } from '../../src/domain/negotiation.js';

const input = {
  goods: 'Cocoa butter',
  usdCents: '18600000',
  reviewerName: 'Mara Okonkwo',
  fundingDeadline: '2026-12-01',
  performanceDeadline: '2027-01-15',
  milestones: [
    { title: 'Shipment', usdCents: '10000000', evidenceKind: 'bill_of_lading', disputeWindowDays: 14 },
    { title: 'Acceptance', usdCents: '8600000', evidenceKind: 'acceptance', disputeWindowDays: 7 },
  ],
};

describe('commercial terms', () => {
  it('keeps the hash stable and requires the milestones to add up', () => {
    const parsed = parseTermsBody(input);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(hashTermsBody(parsed.body)).toBe(hashTermsBody(parsed.body));
    expect(parsed.body.milestones[0]?.dispute_window_days).toBe(14);
    const mismatch = parseTermsBody({
      ...input,
      milestones: [{ title: 'Shipment', usdCents: '1', evidenceKind: 'shipment' }],
    });
    expect(mismatch.ok).toBe(false);
  });

  it('requires three distinct signer addresses', () => {
    expect(tradeSafeSignerSet(['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222']).ok).toBe(false);
    expect(tradeSafeSignerSet([
      '0x1111111111111111111111111111111111111111',
      '0x1111111111111111111111111111111111111111',
      '0x2222222222222222222222222222222222222222',
    ]).ok).toBe(false);
    const ready = tradeSafeSignerSet([
      '0x1111111111111111111111111111111111111111',
      '0x2222222222222222222222222222222222222222',
      '0x3333333333333333333333333333333333333333',
    ]);
    expect(ready.ok).toBe(true);
  });
});
