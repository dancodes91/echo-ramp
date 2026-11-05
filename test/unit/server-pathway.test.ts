import { describe, expect, it } from 'vitest';

import { pathwayForServerTrade } from '../../dashboard/lib/trades/server-pathway.ts';
import type { ServerTradeSummary } from '../../dashboard/lib/platformApi.ts';

function trade(overrides: Partial<ServerTradeSummary> = {}): ServerTradeSummary {
  return {
    id: 'trade-1',
    reference: 'RH-1',
    goods: 'Cocoa',
    usd_cents: '18600000',
    commercial_phase: 'negotiating',
    escrow_status: 'agreed',
    your_role: 'importer',
    importer_signed_at: null,
    exporter_signed_at: null,
    frozen: false,
    milestones: [{ id: 'm1', title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance', task_status: 'open' }],
    documents: [],
    ...overrides,
  };
}

describe('persisted trade progress', () => {
  it('uses the same pathway helper for the next action', () => {
    const open = pathwayForServerTrade(trade());
    expect(open.placeLine).toContain('Terms');
    expect(open.actorLine).toContain('signature');

    const accepted = pathwayForServerTrade(trade({
      commercial_phase: 'executing',
      escrow_status: 'released',
      importer_signed_at: '2026-11-01T00:00:00.000Z',
      exporter_signed_at: '2026-11-01T00:00:00.000Z',
      milestones: [{ id: 'm1', title: 'Order agreed', usd_cents: '18600000', evidence_kind: 'acceptance', task_status: 'released' }],
    }));
    expect(accepted.placeLine).toBe('Settled');
  });

  it('does not offer a guest the business signature', () => {
    const guest = pathwayForServerTrade(trade({ your_role: 'guest' }));
    expect(guest.actorLine).toContain('Signing and funding stay with the businesses');
  });
});
