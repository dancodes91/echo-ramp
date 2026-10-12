import { describe, expect, it } from 'vitest';

import {
  capabilityDecision,
  firstDenialMessage,
} from '../../dashboard/lib/account-capabilities.js';
import type { PlatformAccountCapabilities } from '../../dashboard/lib/platformApi.js';

function readModel(): PlatformAccountCapabilities {
  return {
    account_id: 'account-1',
    policy: 'current_eligibility',
    capabilities: {
      'setup.fiat_provider': { allowed: true, denial_codes: [] },
      'wallet.transfer': { allowed: true, denial_codes: [] },
    },
    eligibility: {
      personal_verification: 'approved',
      kyb_pack_submitted: true,
      sanctions: 'cleared',
      personal_identity_capture: { status: 'approved' },
      echo_kyb_pack: { status: 'submitted' },
      wallet: { allowed: true, denial_codes: [] },
      privy_business_quorum: {
        status: 'active',
        available_members: 2,
        required_members: 2,
        authorization_threshold: 2,
        denial_codes: [],
      },
    },
    providers: [
      {
        provider: 'lydiam',
        display_name: 'Lydiam / BCB',
        status: 'pending',
        verification_status: 'pending',
        capabilities: [],
        actions: {
          connect: { allowed: true, denial_codes: [] },
          fiat_in: {
            allowed: false,
            denial_codes: ['provider_verification_required'],
          },
          fiat_out: null,
        },
      },
      {
        provider: 'privy',
        display_name: 'Privy banking',
        status: 'active',
        verification_status: 'approved',
        capabilities: [],
        actions: {
          connect: { allowed: true, denial_codes: [] },
          fiat_in: { allowed: true, denial_codes: [] },
          fiat_out: { allowed: true, denial_codes: [] },
        },
      },
    ],
  };
}

describe('portal account capability decisions', () => {
  it('does not let a pending provider disable another provider or the wallet', () => {
    const model = readModel();

    expect(capabilityDecision(model, 'fiat.in', 'lydiam').allowed).toBe(false);
    expect(capabilityDecision(model, 'fiat.in', 'privy').allowed).toBe(true);
    expect(capabilityDecision(model, 'wallet.transfer').allowed).toBe(true);
  });

  it('turns denial codes into user-facing copy', () => {
    expect(
      firstDenialMessage({
        allowed: false,
        denial_codes: ['sanctions_clearance_required'],
      }),
    ).toBe('Sanctions screening must clear before this action.');
  });
});
