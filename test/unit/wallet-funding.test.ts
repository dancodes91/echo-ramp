import { describe, expect, it } from 'vitest';

import {
  auditActionForFunding,
  defaultFundingStatus,
  isFundingMethodAllowed,
} from '../../src/lib/wallet-funding.js';

describe('isFundingMethodAllowed', () => {
  it('allows Stripe card and Bridge bank for add funds', () => {
    expect(isFundingMethodAllowed('on_ramp', 'stripe_card')).toBe(true);
    expect(isFundingMethodAllowed('on_ramp', 'bridge_bank')).toBe(true);
  });

  it('allows only Bridge bank for cash out', () => {
    expect(isFundingMethodAllowed('off_ramp', 'bridge_bank')).toBe(true);
    expect(isFundingMethodAllowed('off_ramp', 'stripe_card')).toBe(false);
  });
});

describe('auditActionForFunding', () => {
  it('maps on-ramp to funding_submitted and off-ramp to cashout_requested', () => {
    expect(auditActionForFunding('on_ramp')).toBe('wallet.funding_submitted');
    expect(auditActionForFunding('off_ramp')).toBe('wallet.cashout_requested');
  });
});

describe('defaultFundingStatus', () => {
  it('defaults cash out to requested and add funds to submitted', () => {
    expect(defaultFundingStatus('off_ramp')).toBe('requested');
    expect(defaultFundingStatus('on_ramp')).toBe('submitted');
    expect(defaultFundingStatus('on_ramp', 'started')).toBe('started');
  });
});
