import { beforeEach, describe, expect, it, vi } from 'vitest';

const upsert = vi.fn();
const findByUserId = vi.fn();
const findByAccountId = vi.fn();
const findByProviderSubjectId = vi.fn();
const findLegacyPerson = vi.fn();
const findLegacyBusiness = vi.fn();
const initiate = vi.fn();
const linkRelatedSubjects = vi.fn();
const screenSubject = vi.fn();

vi.mock('../../src/db/repositories/identity-capture.repo.js', () => ({
  identityCaptureRepo: {
    upsert: (...args: unknown[]) => upsert(...args),
    findByUserId: (...args: unknown[]) => findByUserId(...args),
    findByAccountId: (...args: unknown[]) => findByAccountId(...args),
    findByProviderSubjectId: (...args: unknown[]) => findByProviderSubjectId(...args),
  },
}));

vi.mock('../../src/db/repositories/compliance.repo.js', () => ({
  complianceRepo: {
    findKycProfileByUserId: (...args: unknown[]) => findLegacyPerson(...args),
  },
}));

vi.mock('../../src/db/repositories/business-kyb.repo.js', () => ({
  businessKybRepo: {
    findByAccountId: (...args: unknown[]) => findLegacyBusiness(...args),
  },
}));

vi.mock('../../src/adapters/identity-capture.registry.js', () => ({
  getIdentityCaptureProvider: () => ({
    provider: 'sumsub',
    initiate: (...args: unknown[]) => initiate(...args),
    verifyWebhook: vi.fn(),
    normalizeWebhook: vi.fn(),
    linkRelatedSubjects: (...args: unknown[]) => linkRelatedSubjects(...args),
  }),
}));

vi.mock('../../src/services/compliance-screening.service.js', () => ({
  complianceScreeningService: {
    screenSubject: (...args: unknown[]) => screenSubject(...args),
  },
}));

describe('identity capture service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findByUserId.mockResolvedValue(null);
    findByAccountId.mockResolvedValue(null);
    findByProviderSubjectId.mockResolvedValue(null);
    findLegacyPerson.mockResolvedValue(null);
    findLegacyBusiness.mockResolvedValue(null);
    upsert.mockImplementation(async (input) => ({ id: 'record-1', ...input }));
    screenSubject.mockResolvedValue({ decision: 'clear' });
  });

  it('initiates an individual through the registry and persists neutral references', async () => {
    initiate.mockResolvedValue({
      provider: 'sumsub',
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      providerSubjectId: 'applicant-1',
      providerExternalUserId: '11111111-1111-4111-8111-111111111111',
      externalToken: 'token',
      redirectUrl: 'https://example.test',
      status: 'pending',
    });
    const { identityCaptureService } = await import(
      '../../src/services/identity-capture.service.js'
    );

    await identityCaptureService.initiateIndividual(
      '11111111-1111-4111-8111-111111111111',
      'basic' as never,
    );

    expect(initiate).toHaveBeenCalledWith({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      level: 'basic',
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'sumsub',
        providerSubjectId: 'applicant-1',
        subjectType: 'individual',
      }),
    );
  });

  it('resolves webhook subjects from external references and stores only normalized metadata', async () => {
    findByProviderSubjectId.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      accountId: null,
    });
    const { identityCaptureService } = await import(
      '../../src/services/identity-capture.service.js'
    );
    const recorded = await identityCaptureService.recordWebhook({
      provider: 'sumsub',
      externalEventId: 'event-1',
      eventType: 'applicantReviewed',
      actionable: true,
      subjectType: 'individual',
      internalSubjectId: null,
      providerSubjectId: 'applicant-1',
      providerExternalUserId: null,
      status: 'approved',
      providerStatus: 'completed',
      reviewAnswer: 'GREEN',
      reviewRejectType: null,
    });

    expect(recorded.internalSubjectId).toBe('11111111-1111-4111-8111-111111111111');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        internalSubjectId: '11111111-1111-4111-8111-111111111111',
        status: 'approved',
        metadata: expect.objectContaining({ last_webhook_type: 'applicantReviewed' }),
      }),
    );
    expect(JSON.stringify(upsert.mock.calls[0]?.[0])).not.toContain('raw');
    expect(screenSubject).toHaveBeenCalledWith({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      identityReference: 'applicant-1',
      idempotencyKey: 'identity:sumsub:event-1',
    });
  });

  it.each(['pending', 'awaiting_user', 'on_hold', 'retry_required'] as const)(
    'does not regress an approved identity on a stale %s webhook',
    async (status) => {
      findByProviderSubjectId.mockResolvedValue({
        userId: '11111111-1111-4111-8111-111111111111',
        accountId: null,
        status: 'approved',
      });
      const { identityCaptureService } = await import(
        '../../src/services/identity-capture.service.js'
      );
      const recorded = await identityCaptureService.recordWebhook({
        provider: 'sumsub',
        externalEventId: `event-${status}`,
        eventType: 'applicantPending',
        actionable: true,
        subjectType: 'individual',
        internalSubjectId: null,
        providerSubjectId: 'applicant-1',
        providerExternalUserId: null,
        status,
        providerStatus: status,
        reviewAnswer: null,
        reviewRejectType: null,
      });

      expect(recorded.status).toBe('approved');
      expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved' }));
      expect(screenSubject).not.toHaveBeenCalled();
    },
  );

  it('allows an authoritative rejection to replace approval', async () => {
    findByProviderSubjectId.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      accountId: null,
      status: 'approved',
    });
    const { identityCaptureService } = await import(
      '../../src/services/identity-capture.service.js'
    );
    const recorded = await identityCaptureService.recordWebhook({
      provider: 'sumsub',
      externalEventId: 'event-rejected',
      eventType: 'applicantReviewed',
      actionable: true,
      subjectType: 'individual',
      internalSubjectId: null,
      providerSubjectId: 'applicant-1',
      providerExternalUserId: null,
      status: 'rejected',
      providerStatus: 'completed',
      reviewAnswer: 'RED',
      reviewRejectType: 'FINAL',
    });

    expect(recorded.status).toBe('rejected');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ status: 'rejected' }));
  });

  it('read-through backfills the generic store from legacy person KYC', async () => {
    findLegacyPerson.mockResolvedValue({
      userId: '11111111-1111-4111-8111-111111111111',
      sumsubApplicantId: 'legacy-applicant',
      level: 'advanced',
      status: 'approved',
    });
    const { identityCaptureService } = await import(
      '../../src/services/identity-capture.service.js'
    );

    await identityCaptureService.findIndividual(
      '11111111-1111-4111-8111-111111111111',
    );

    expect(upsert).toHaveBeenCalledWith({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      provider: 'sumsub',
      providerSubjectId: 'legacy-applicant',
      providerExternalUserId: '11111111-1111-4111-8111-111111111111',
      level: 'advanced',
      status: 'approved',
      metadata: { compatibility_backfill: 'sumsub_kyc_profiles' },
    });
  });

  it('rejects non-internal subject identifiers before provider calls', async () => {
    const { identityCaptureService } = await import(
      '../../src/services/identity-capture.service.js'
    );
    await expect(
      identityCaptureService.initiateIndividual('provider-owned-id', 'basic' as never),
    ).rejects.toMatchObject({ code: 'invalid_identity_subject' });
    expect(initiate).not.toHaveBeenCalled();
  });
});
