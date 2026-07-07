import { describe, expect, it } from 'vitest';

import type { CompliancePack } from '../../src/adapters/adapter.types.js';
import {
  mapLydiamComplianceStatus,
  mapLydiamSubmissionStatus,
  toLydiamCompliancePack,
} from '../../src/adapters/lydiam/lydiam-pack.mapper.js';

describe('lydiam-pack.mapper', () => {
  const pack: CompliancePack = {
    userId: 'user-123',
    sumsubApplicantId: 'app-456',
    firstName: 'Jane',
    lastName: 'Doe',
    dateOfBirth: '1990-05-15',
    nationality: 'US',
    addressLine1: '1 Main St',
    city: 'New York',
    postcode: '10001',
    country: 'US',
    documentType: 'passport',
  };

  it('maps Echo CompliancePack to Lydiam JSON schema', () => {
    const mapped = toLydiamCompliancePack(pack);
    expect(mapped.external_user_id).toBe('user-123');
    expect(mapped.sumsub_applicant_id).toBe('app-456');
    expect(mapped.individual.first_name).toBe('Jane');
    expect(mapped.individual.address.line1).toBe('1 Main St');
  });

  it('normalises partner submission statuses', () => {
    expect(mapLydiamSubmissionStatus('cleared')).toBe('approved');
    expect(mapLydiamSubmissionStatus('denied')).toBe('rejected');
    expect(mapLydiamSubmissionStatus('in_review')).toBe('review');
    expect(mapLydiamSubmissionStatus('submitted')).toBe('pending');
  });

  it('normalises order compliance statuses', () => {
    expect(mapLydiamComplianceStatus('approved')).toBe('cleared');
    expect(mapLydiamComplianceStatus('denied')).toBe('rejected');
    expect(mapLydiamComplianceStatus(undefined)).toBeUndefined();
  });
});
