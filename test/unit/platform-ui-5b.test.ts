import { describe, expect, it } from 'vitest';

import { explorerAddressUrl, explorerTxUrl } from '../../dashboard/lib/explorer.ts';
import { activityToCsv } from '../../dashboard/lib/activityCsv.ts';
import type { PlatformActivityItem } from '../../dashboard/lib/platformApi.ts';

describe('explorer URLs', () => {
  it('maps CAIP-2 chains and aliases without guessing unknown networks', () => {
    expect(explorerTxUrl('eip155:8453', '0xabc')).toBe('https://basescan.org/tx/0xabc');
    expect(explorerTxUrl('base', '0xabc')).toBe('https://basescan.org/tx/0xabc');
    expect(explorerAddressUrl('eip155:1', '0xdef')).toBe('https://etherscan.io/address/0xdef');
    expect(explorerTxUrl('solana:mainnet', '0xabc')).toBeNull();
    expect(explorerTxUrl('eip155:8453', '')).toBeNull();
  });
});

describe('activity CSV', () => {
  it('escapes commas and quotes without inventing amounts', () => {
    const items: PlatformActivityItem[] = [
      {
        id: '1',
        kind: 'rail_order',
        title: 'Honeycoin, Africa',
        amount: '10.50',
        asset: 'USDC',
        direction: 'in',
        status: 'pending',
        created_at: '2026-09-11T00:00:00.000Z',
        reference: 'say "hello"',
        explorer_url: null,
      },
    ];
    const csv = activityToCsv(items);
    expect(csv).toContain('"Honeycoin, Africa"');
    expect(csv).toContain('"say ""hello"""');
    expect(csv).toContain('10.50');
  });
});
