import { describe, expect, it } from 'vitest';

import {
  StubComplianceScreeningProvider,
  UnavailableComplianceScreeningProvider,
} from '../../src/adapters/compliance-screening.adapter.js';

describe('stub compliance screening provider', () => {
  it('uses explicit deterministic subject and address fixtures', async () => {
    const adapter = new StubComplianceScreeningProvider({
      subjects: {
        'individual:user-blocked': {
          decision: 'blocked',
          reasonCodes: ['fixture_subject_blocked'],
        },
      },
      addresses: {
        'eip155:8453:0x0000000000000000000000000000000000000001': {
          decision: 'review',
          reasonCodes: ['fixture_address_review'],
        },
      },
      defaultSubject: { decision: 'clear', reasonCodes: ['fixture_default_clear'] },
      defaultAddress: { decision: 'clear', reasonCodes: ['fixture_default_clear'] },
    });

    const subject = await adapter.screenSubject({
      subjectType: 'individual',
      internalSubjectId: 'user-blocked',
      identityReference: 'identity-1',
      idempotencyKey: 'subject-1',
      checks: ['sanctions', 'pep'],
    });
    const address = await adapter.screenAddress({
      transferId: 'transfer-1',
      chain: 'eip155:8453',
      address: '0x0000000000000000000000000000000000000001',
      role: 'destination',
      idempotencyKey: 'address-1',
    });

    expect(subject).toMatchObject({
      decision: 'blocked',
      reasonCodes: ['fixture_subject_blocked'],
    });
    expect(address).toMatchObject({
      decision: 'review',
      reasonCodes: ['fixture_address_review'],
    });
  });

  it('fails closed when sandbox/live screening has no verified provider adapter', async () => {
    const adapter = new UnavailableComplianceScreeningProvider();
    await expect(
      adapter.screenSubject({
        subjectType: 'individual',
        internalSubjectId: 'user-1',
        identityReference: 'identity-1',
        idempotencyKey: 'subject-1',
        checks: ['sanctions', 'pep'],
      }),
    ).rejects.toThrow('compliance_screening_provider_unavailable');
    await expect(
      adapter.screenAddress({
        transferId: 'transfer-1',
        chain: 'eip155:8453',
        address: '0x0000000000000000000000000000000000000001',
        role: 'source',
        idempotencyKey: 'address-1',
      }),
    ).rejects.toThrow('compliance_screening_provider_unavailable');
  });
});
