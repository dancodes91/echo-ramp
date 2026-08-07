import { describe, expect, it } from 'vitest';

import {
  actionEnabled,
  deriveDemoJourney,
  nextEnabledAction,
  nextStepHint,
} from '../../dashboard/lib/consoleLogic.js';
import type { DebugSnapshot } from '../../dashboard/lib/types.js';

function baseDebug(overrides: Partial<DebugSnapshot> = {}): DebugSnapshot {
  return {
    session: {
      id: '11111111-1111-1111-1111-111111111111',
      user_id: 'u1',
      integrator_id: 'i1',
      direction: 'off_ramp',
      state: 'kyc_pending',
      sub_status: {},
      required_actions: ['kyc'],
      source_asset: 'RLUSD',
      target_asset: 'USD',
      amount: '1000.00',
      currency: 'USD',
      corridor: 'US',
      metadata: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    kyc: null,
    compliance_submission: null,
    named_account: null,
    wallets: [],
    bank_links: [],
    active_quote: null,
    order: null,
    payment_authorisation: null,
    transfer: null,
    ledger_events: [],
    inbound_webhooks: [],
    audit_logs: [],
    outbound_webhooks: [],
    ...overrides,
  };
}

describe('Ramp Console demo logic (STATUS #19)', () => {
  it('enables KYC approve while kyc is pending', () => {
    const debug = baseDebug();
    expect(actionEnabled('kyc-approved', debug)).toBe(true);
    expect(nextEnabledAction('off_ramp', debug)).toBe('kyc-approved');
    expect(nextStepHint(debug)).toMatch(/Approve KYC/i);
  });

  it('derives a create-current journey before a session exists', () => {
    const steps = deriveDemoJourney({
      hasSession: false,
      debug: null,
      hint: 'Create a session to begin.',
    });
    expect(steps[0]?.status).toBe('current');
    expect(steps[1]?.status).toBe('pending');
  });

  it('marks widget as current when the hint points at the embed', () => {
    const debug = baseDebug({
      session: {
        ...baseDebug().session,
        state: 'onboarding',
        required_actions: ['wallet'],
        sub_status: { wallet: 'required' },
      },
    });
    const hint = nextStepHint(debug);
    expect(hint).toMatch(/in the widget/i);
    const steps = deriveDemoJourney({ hasSession: true, debug, hint });
    expect(steps.find((s) => s.id === 'widget')?.status).toBe('current');
    expect(steps.find((s) => s.id === 'create')?.status).toBe('done');
  });

  it('marks simulate as current when a console button is next', () => {
    const debug = baseDebug();
    const hint = nextStepHint(debug);
    const steps = deriveDemoJourney({ hasSession: true, debug, hint });
    expect(steps.find((s) => s.id === 'simulate')?.status).toBe('current');
  });

  it('marks all journey steps done when the session completed', () => {
    const debug = baseDebug({
      session: { ...baseDebug().session, state: 'completed', required_actions: [] },
    });
    const steps = deriveDemoJourney({
      hasSession: true,
      debug,
      hint: nextStepHint(debug),
    });
    expect(steps.every((s) => s.status === 'done')).toBe(true);
  });
});
