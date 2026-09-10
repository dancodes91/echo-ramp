import { describe, expect, it } from 'vitest';

import {
  mapBridgeCapabilities,
  mapBridgeVerificationStatus,
  mapPrivyActionStatus,
  outstandingFromStatus,
} from '../../src/adapters/privy/privy-kyc-map.js';
import { MovementCapability, MovementStatus, VerificationStatus } from '../../src/types/index.js';

describe('mapBridgeVerificationStatus', () => {
  it('maps Bridge customer statuses onto the canonical table', () => {
    expect(mapBridgeVerificationStatus('not_started')).toBe(VerificationStatus.NotStarted);
    expect(mapBridgeVerificationStatus('incomplete')).toBe(VerificationStatus.Pending);
    expect(mapBridgeVerificationStatus('under_review')).toBe(VerificationStatus.InReview);
    expect(mapBridgeVerificationStatus('approved')).toBe(VerificationStatus.Approved);
    expect(mapBridgeVerificationStatus('active')).toBe(VerificationStatus.Approved);
    expect(mapBridgeVerificationStatus('rejected')).toBe(VerificationStatus.Rejected);
    expect(mapBridgeVerificationStatus('expired')).toBe(VerificationStatus.Expired);
  });
});

describe('mapBridgeCapabilities', () => {
  it('grants only capabilities Privy reports as active', () => {
    expect(
      mapBridgeCapabilities({
        payin_fiat: 'active',
        payout_fiat: 'pending',
        payin_crypto: 'active',
        payout_crypto: 'inactive',
      }),
    ).toEqual([MovementCapability.FiatIn, MovementCapability.CryptoIn]);
  });
});

describe('outstandingFromStatus', () => {
  it('unions requirements_due with endorsement gaps', () => {
    expect(
      outstandingFromStatus({
        requirementsDue: ['external_account'],
        endorsements: [{ missing: ['government_id_verification', 'external_account'] }],
      }),
    ).toEqual(['external_account', 'government_id_verification']);
  });
});

describe('mapPrivyActionStatus', () => {
  it('maps wallet-action verbs onto movement states', () => {
    expect(mapPrivyActionStatus('succeeded')).toEqual({
      status: MovementStatus.Confirmed,
      reason: 'provider_settled',
    });
    expect(mapPrivyActionStatus('failed')).toEqual({
      status: MovementStatus.Failed,
      reason: 'provider_rejected',
    });
    expect(mapPrivyActionStatus('created')).toEqual({
      status: MovementStatus.Pending,
      reason: 'provider_accepted',
    });
  });
});
