import { describe, expect, it } from 'vitest';

import { SumsubAdapter } from '../../src/adapters/sumsub.adapter.js';

describe('Sumsub identity capture adapter', () => {
  const adapter = new SumsubAdapter();

  it('normalizes individual approvals without retaining raw PII', () => {
    const event = adapter.normalizeWebhook({
      type: 'applicantReviewed',
      correlationId: 'event-1',
      applicantId: 'applicant-1',
      externalUserId: '11111111-1111-4111-8111-111111111111',
      reviewStatus: 'completed',
      reviewResult: { reviewAnswer: 'GREEN' },
      fixedInfo: { firstName: 'Sensitive', lastName: 'Person' },
    });

    expect(event).toEqual({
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
    });
    expect(JSON.stringify(event)).not.toContain('Sensitive');
  });

  it('normalizes retryable business decisions onto an internal account id', () => {
    const event = adapter.normalizeWebhook({
      type: 'applicantWorkflowCompleted',
      applicant: {
        id: 'company-applicant-1',
        externalUserId: 'business:22222222-2222-4222-8222-222222222222',
        type: 'company',
      },
      reviewResult: { reviewAnswer: 'RED', reviewRejectType: 'RETRY' },
    });

    expect(event).toMatchObject({
      actionable: true,
      subjectType: 'business',
      internalSubjectId: '22222222-2222-4222-8222-222222222222',
      providerSubjectId: 'company-applicant-1',
      status: 'retry_required',
    });
    expect(event.externalEventId).toBe(
      'applicantWorkflowCompleted:company-applicant-1:RED',
    );
  });

  it('rejects malformed external payloads before routing', () => {
    expect(() => adapter.normalizeWebhook({ applicantId: 'applicant-1' })).toThrowError(
      expect.objectContaining({ code: 'invalid_webhook', statusCode: 400 }),
    );
    expect(() =>
      adapter.normalizeWebhook({ type: 'applicantReviewed', applicantId: 42 }),
    ).toThrowError(expect.objectContaining({ code: 'invalid_webhook' }));
  });

  it('marks unknown event types as safely non-actionable', () => {
    expect(
      adapter.normalizeWebhook({
        type: 'applicantPersonalInfoChanged',
        applicantId: 'applicant-1',
      }),
    ).toMatchObject({ actionable: false, status: null });
  });
});
