import { describe, expect, it } from 'vitest';

import type { ServerTradeDetail } from '../../dashboard/lib/platformApi';
import { recordFromServerTrade } from '../../dashboard/lib/trades/server-record';

function trade(overrides: Partial<ServerTradeDetail> = {}): ServerTradeDetail {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    workspace_id: '22222222-2222-4222-8222-222222222222',
    reference: 'RH-24110',
    goods: 'Cocoa butter',
    usd_cents: '100000',
    escrow_status: 'awaiting_funds',
    commercial_phase: 'terms_locked',
    reviewer_name: 'Mara Okonkwo',
    effective_terms_version_id: '33333333-3333-4333-8333-333333333333',
    recorded_funding_cents: '100000',
    confirmed_funded_cents: '0',
    escrow_on_chain: false,
    your_role: 'importer',
    importer_name: 'Northgate Foods Ltd',
    exporter_name: 'Harbour Export Co.',
    frozen_at: null,
    freeze_lift_importer_at: null,
    freeze_lift_exporter_at: null,
    milestones: [],
    messages: [],
    documents: [],
    participants: [],
    activity: [],
    finance: { kind: 'factoring', payload: { advance_cents: '10' } },
    safe: null,
    proposals: [],
    terms_versions: [{
      id: '33333333-3333-4333-8333-333333333333',
      version: 1,
      note: 'Opening terms',
      body_sha256: 'abc',
      importer_signed_at: '2026-11-01T00:00:00.000Z',
      exporter_signed_at: '2026-11-01T00:00:00.000Z',
      locked_at: '2026-11-01T00:00:00.000Z',
      body: {
        goods: 'Cocoa butter',
        usd_cents: '100000',
        reviewer_name: 'Mara Okonkwo',
        funding_deadline: '2026-12-01',
        performance_deadline: '2027-01-15',
        milestones: [],
      },
    }],
    ...overrides,
  };
}

describe('shared trade window record', () => {
  it('does not treat an application funding record as escrow funding', () => {
    const mapped = recordFromServerTrade(trade());
    expect(mapped.record.payments).toEqual([]);
    expect(mapped.record.escrowStatus).toBe('awaiting_funds');
    expect(mapped.record.settlementConfirmedAt).toBeNull();
    expect(mapped.record.bridge).toBeNull();
    expect(mapped.record.factoring).toBeNull();
    expect(JSON.stringify(mapped.record)).not.toMatch(/advance_cents|tenor_days/);
  });

  it('shows escrow only after a confirmed funding state and settlement only after release', () => {
    const funded = recordFromServerTrade(trade({
      escrow_status: 'funded',
      confirmed_funded_cents: '100000',
      escrow_on_chain: true,
    }));
    expect(funded.record.payments).toEqual([
      expect.objectContaining({ amountCents: '100000' }),
    ]);
    expect(funded.record.settlementConfirmedAt).toBeNull();
    const released = recordFromServerTrade(trade({
      escrow_status: 'released',
      confirmed_funded_cents: '100000',
      escrow_on_chain: true,
    }));
    expect(released.record.settlementConfirmedAt).toBe('on-chain');
  });
});
