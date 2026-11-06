import { describe, expect, it } from 'vitest';

import { standingFor } from '../../src/services/business-standing.service.js';

describe('business standing', () => {
  it('keeps verification and Rheza financial eligibility independent', () => {
    expect(standingFor('pending', null)).toEqual({
      verification: 'unverified',
      financial_access: 'unavailable',
    });
    expect(standingFor('pending', 'sumsub_approved')).toEqual({
      verification: 'kyb_verified',
      financial_access: 'unavailable',
    });
    expect(standingFor('active', null)).toEqual({
      verification: 'unverified',
      financial_access: 'unavailable',
    });
    expect(standingFor('active', 'approved')).toEqual({
      verification: 'kyb_verified',
      financial_access: 'eligible',
    });
    expect(standingFor('suspended', 'sumsub_approved')).toEqual({
      verification: 'kyb_verified',
      financial_access: 'unavailable',
    });
  });
});
