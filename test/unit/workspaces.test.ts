import { describe, expect, it } from 'vitest';

import {
  canAttachTradeDocument,
  canReadTrade,
  canSignTradeTerms,
  financeVisibleToCaller,
  guestGrant,
  sharedPayloadHasPrivateFinance,
} from '../../src/domain/workspaces.ts';

const trade = { importerAccountId: 'importer', exporterAccountId: 'exporter' };

describe('workspace permissions', () => {
  it('keeps guest access separate from a signature', () => {
    expect(guestGrant('view_message')).toEqual({ access: 'view_message', canSignTerms: false, canSignSafe: false });
    expect(guestGrant('view_message_attach')).toEqual({
      access: 'view_message_attach',
      canSignTerms: false,
      canSignSafe: false,
    });
    expect(canSignTradeTerms(false)).toBe(false);
  });

  it('lets an attach guest add a file and refuses a message guest', () => {
    const messageGuest = { trade, accountIds: [], participantAccess: 'view_message' as const };
    const attachGuest = { trade, accountIds: [], participantAccess: 'view_message_attach' as const };
    expect(canReadTrade(messageGuest)).toBe(true);
    expect(canAttachTradeDocument(messageGuest)).toBe(false);
    expect(canAttachTradeDocument(attachGuest)).toBe(true);
    expect(canReadTrade({ trade, accountIds: [], participantAccess: null })).toBe(false);
  });

  it('returns only the caller’s private finance', () => {
    const rows = [
      { accountId: 'importer', payload: { tenor_days: 60 } },
      { accountId: 'exporter', payload: { advance_cents: '100' } },
    ];
    expect(financeVisibleToCaller(rows, ['exporter'])?.payload).toEqual({ advance_cents: '100' });
    const shared = { goods: 'Cocoa', finance: null, messages: [{ body: 'The booking is confirmed.' }] };
    expect(sharedPayloadHasPrivateFinance(shared)).toBe(false);
  });
});
