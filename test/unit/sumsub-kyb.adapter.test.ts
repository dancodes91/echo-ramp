import { describe, expect, it } from 'vitest';

import {
  SumsubAdapter,
  SUMSUB_UK_MOCK_COMPANIES,
  businessExternalUserId,
  isCompanySumsubPayload,
  parseBusinessAccountId,
} from '../../src/adapters/sumsub.adapter.js';
import { signSumsubRequest } from '../../src/lib/sumsub-signature.js';
import { BusinessKybRelationship } from '../../src/types/index.js';

describe('Sumsub KYB adapter contract', () => {
  const adapter = new SumsubAdapter();

  it('builds a company applicant payload with type company and fixedInfo.companyInfo', () => {
    for (const registrationNumber of SUMSUB_UK_MOCK_COMPANIES) {
      const externalUserId = businessExternalUserId('11111111-1111-4111-8111-111111111111');
      const payload = adapter.buildCompanyApplicantPayload(externalUserId, {
        companyName: 'Sumsub Mock Ltd',
        registrationNumber,
        country: 'GBR',
      });
      expect(payload).toEqual({
        externalUserId,
        type: 'company',
        fixedInfo: {
          companyInfo: {
            companyName: 'Sumsub Mock Ltd',
            registrationNumber,
            country: 'GBR',
          },
        },
      });
    }
  });

  it('uses a distinct business external user id', () => {
    const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(businessExternalUserId(accountId)).toBe(`business:${accountId}`);
    expect(parseBusinessAccountId(`business:${accountId}`)).toBe(accountId);
    expect(parseBusinessAccountId(accountId)).toBeNull();
  });

  it('detects company webhooks by applicantType or business external id', () => {
    expect(isCompanySumsubPayload({ applicantType: 'company' })).toBe(true);
    expect(
      isCompanySumsubPayload({
        externalUserId: 'business:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      }),
    ).toBe(true);
    expect(isCompanySumsubPayload({ externalUserId: 'person-user-id' })).toBe(false);
  });

  it('signs company token refresh requests with Sumsub HMAC headers', () => {
    const secret = 'test-secret-key';
    const ts = '1607551635';
    const path = '/resources/accessTokens/sdk';
    const body = JSON.stringify({
      userId: 'business:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      levelName: 'basic-kyb-level',
      ttlInSecs: 600,
    });
    const sig = signSumsubRequest(secret, 'POST', path, body, ts);
    expect(sig).toMatch(/^[a-f0-9]{64}$/);
    expect(signSumsubRequest(secret, 'POST', path, body, ts)).toBe(sig);
  });

  it('returns stub company tokens when Sumsub is not live', async () => {
    const result = await adapter.createOrRefreshCompanyApplicant({
      accountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      company: {
        companyName: 'Stub Co',
        registrationNumber: '12-3456789',
        country: 'USA',
      },
    });
    expect(result.applicantId).toMatch(/^sumsub-stub-company-/);
    expect(result.accessToken).toMatch(/^stub-sumsub-token-business:/);
    expect(result.externalUserId).toBe('business:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  });

  it('no-ops person-to-company linking in stub mode', async () => {
    await expect(
      adapter.linkPersonToCompany({
        companyApplicantId: 'company-1',
        personApplicantId: 'person-1',
        relationship: BusinessKybRelationship.Director,
      }),
    ).resolves.toBeUndefined();
  });
});
