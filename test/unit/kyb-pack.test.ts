import { describe, expect, it } from 'vitest';

import { kybPackSubmitSchema } from '../../src/schemas/kyb-pack.schema.js';
import { contactEmailFromPack } from '../../src/domain/kyb-pack.js';

const completePack = {
  legalBusinessName: 'Echo Test Ltd',
  businessRegistrationNumber: '12345678',
  countryOfRegistration: 'GB',
  registeredAddress: {
    country: 'GB',
    city: 'London',
    addressLine1: '1 Test Street',
    postcode: 'EC1A 1BB',
  },
  directors: [{ name: 'Ada Lovelace', email: 'ada@example.com' }],
  beneficialOwners: [{ name: 'Ada Lovelace', email: 'ada@example.com', ownershipPercentage: '100' }],
  contactEmail: 'ops@example.com',
  businessActivityDescription: 'Treasury and payments',
  acceptTerms: true as const,
};

describe('Echo KYB pack', () => {
  it('requires the regulator-facing fields on submit', () => {
    const parsed = kybPackSubmitSchema.safeParse(completePack);
    expect(parsed.success).toBe(true);
  });

  it('rejects submit without a legal name', () => {
    const parsed = kybPackSubmitSchema.safeParse({ ...completePack, legalBusinessName: '' });
    expect(parsed.success).toBe(false);
  });

  it('exposes contact email for provider prefill', () => {
    expect(contactEmailFromPack(completePack)).toBe('ops@example.com');
    expect(contactEmailFromPack({})).toBeNull();
  });
});
