import { beforeEach, describe, expect, it, vi } from 'vitest';

const storeInbound = vi.fn();
const claimForProcessing = vi.fn();
const releaseClaim = vi.fn();
const handleIndividual = vi.fn();
const handleBusiness = vi.fn();
const normalizeWebhook = vi.fn();
const parseNormalizedWebhook = vi.fn();
const recordWebhook = vi.fn();

vi.mock('../../src/db/repositories/webhooks.repo.js', () => ({
  webhooksRepo: {
    storeInbound: (...args: unknown[]) => storeInbound(...args),
    claimForProcessing: (...args: unknown[]) => claimForProcessing(...args),
    releaseClaim: (...args: unknown[]) => releaseClaim(...args),
  },
}));

vi.mock('../../src/queue/client.js', () => ({
  isQueueProcessingEnabled: () => false,
  publishEvent: vi.fn(),
}));

vi.mock('../../src/services/compliance.service.js', () => ({
  complianceService: {
    handleIdentityWebhook: (...args: unknown[]) => handleIndividual(...args),
  },
}));

vi.mock('../../src/services/business-kyb.service.js', () => ({
  businessKybService: {
    handleIdentityWebhook: (...args: unknown[]) => handleBusiness(...args),
  },
}));

vi.mock('../../src/services/identity-capture.service.js', () => ({
  identityCaptureService: {
    verifyWebhook: () => true,
    normalizeWebhook: (...args: unknown[]) => normalizeWebhook(...args),
    parseNormalizedWebhook: (...args: unknown[]) => parseNormalizedWebhook(...args),
    recordWebhook: (...args: unknown[]) => recordWebhook(...args),
  },
}));

describe('identity webhook routing', () => {
  const event = {
    provider: 'sumsub',
    externalEventId: 'event-1',
    eventType: 'applicantReviewed',
    actionable: true,
    subjectType: 'individual',
    internalSubjectId: '11111111-1111-4111-8111-111111111111',
    providerSubjectId: 'applicant-1',
    providerExternalUserId: '11111111-1111-4111-8111-111111111111',
    status: 'approved',
    providerStatus: 'completed',
    reviewAnswer: 'GREEN',
    reviewRejectType: null,
  };
  const record = {
    id: 'inbox-1',
    source: 'sumsub',
    payload: event,
    signatureVerified: true,
    externalEventId: 'event-1',
    processedAt: null as Date | null,
    createdAt: new Date(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    record.processedAt = null;
    normalizeWebhook.mockReturnValue(event);
    parseNormalizedWebhook.mockReturnValue(event);
    recordWebhook.mockResolvedValue(event);
    handleIndividual.mockResolvedValue({ processed: true, skipped: false });
    storeInbound.mockResolvedValue({ record, duplicate: false });
    claimForProcessing.mockImplementation(async () => {
      record.processedAt = new Date();
      return record;
    });
  });

  it('stores only the normalized event and routes a person once', async () => {
    const { handleSumsubWebhook } = await import(
      '../../src/services/sumsub-webhook.service.js'
    );
    const payload = {
      ...event,
      fixedInfo: { firstName: 'Sensitive' },
    };
    await handleSumsubWebhook(JSON.stringify(payload), payload, 'signature');

    expect(storeInbound).toHaveBeenCalledWith('sumsub', event, true, 'event-1');
    expect(JSON.stringify(storeInbound.mock.calls[0]?.[1])).not.toContain('Sensitive');
    expect(handleIndividual).toHaveBeenCalledTimes(1);
    expect(handleBusiness).not.toHaveBeenCalled();
  });

  it('does not route an already processed duplicate again', async () => {
    record.processedAt = new Date();
    storeInbound.mockResolvedValue({ record, duplicate: true });
    const { handleSumsubWebhook } = await import(
      '../../src/services/sumsub-webhook.service.js'
    );
    const result = await handleSumsubWebhook('{}', {}, 'signature');

    expect(result).toMatchObject({ duplicate: true, processed: true, queued: false });
    expect(claimForProcessing).not.toHaveBeenCalled();
    expect(handleIndividual).not.toHaveBeenCalled();
  });
});
