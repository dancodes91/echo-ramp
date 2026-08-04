import { describe, expect, it } from 'vitest';

import { resolveStep } from './stepRouter.js';
import type { ClientSession } from '../types.js';

function baseSession(overrides: Partial<ClientSession>): ClientSession {
  return {
    session_id: 's1',
    client_token: 't',
    state: 'onboarding',
    sub_status: { wallet: 'required' },
    required_actions: ['wallet'],
    direction: 'off_ramp',
    source_asset: 'RLUSD',
    target_asset: 'USD',
    amount: '1000',
    currency: 'USD',
    corridor: 'US',
    metadata: {},
    expires_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    kyc: { level: null, status: null },
    named_account: null,
    wallets: [],
    active_quote: null,
    active_order: null,
    ...overrides,
  };
}

describe('resolveStep', () => {
  it('routes kyc when required', () => {
    expect(resolveStep(baseSession({ required_actions: ['kyc'], state: 'kyc_pending' }))).toBe('kyc');
  });

  it('routes wallet-to-wallet transfer', () => {
    expect(
      resolveStep(
        baseSession({
          direction: 'wallet_to_wallet',
          required_actions: ['transfer'],
          state: 'quote_pending',
          wallets: [
            { id: '1', address: 'rA', chain: 'XRPL', asset: 'RLUSD', status: 'approved' },
            { id: '2', address: 'rB', chain: 'XRPL', asset: 'RLUSD', status: 'approved' },
          ],
        }),
      ),
    ).toBe('transfer');
  });
});
