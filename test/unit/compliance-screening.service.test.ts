import { beforeEach, describe, expect, it, vi } from 'vitest';

const screenSubject = vi.fn();
const findSubjectByIdempotencyKey = vi.fn();
const findCurrentSubject = vi.fn();
const saveSubject = vi.fn();
const appendSubjectEvent = vi.fn();

vi.mock('../../src/adapters/compliance-screening.adapter.js', () => ({
  getComplianceScreeningProvider: () => ({
    provider: 'stub',
    screenSubject: (...args: unknown[]) => screenSubject(...args),
    screenAddress: vi.fn(),
  }),
}));

vi.mock('../../src/db/repositories/compliance-screening.repo.js', () => ({
  complianceScreeningRepo: {
    findSubjectByIdempotencyKey: (...args: unknown[]) =>
      findSubjectByIdempotencyKey(...args),
    findCurrentSubject: (...args: unknown[]) => findCurrentSubject(...args),
    saveSubject: (...args: unknown[]) => saveSubject(...args),
    appendSubjectEvent: (...args: unknown[]) => appendSubjectEvent(...args),
    findAddressByIdempotencyKey: vi.fn(),
    appendAddress: vi.fn(),
  },
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: { record: vi.fn() },
}));

function providerResult(decision: 'clear' | 'review' | 'blocked') {
  const screenedAt = new Date('2026-10-12T12:00:00.000Z');
  return {
    provider: 'stub',
    decision,
    providerReference: `fixture:${decision}`,
    reasonCodes: [`fixture_${decision}`],
    screenedAt,
    expiresAt: new Date('2099-10-13T12:00:00.000Z'),
  };
}

describe('compliance screening service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findSubjectByIdempotencyKey.mockResolvedValue(null);
    findCurrentSubject.mockResolvedValue(null);
    saveSubject.mockImplementation(async (input) => ({ id: 'screening-1', ...input }));
  });

  for (const decision of ['clear', 'review', 'blocked'] as const) {
    it(`persists the deterministic ${decision} decision and immutable event`, async () => {
      screenSubject.mockResolvedValue(providerResult(decision));
      const { complianceScreeningService } = await import(
        '../../src/services/compliance-screening.service.js'
      );
      const result = await complianceScreeningService.screenSubject({
        subjectType: 'individual',
        internalSubjectId: '11111111-1111-4111-8111-111111111111',
        identityReference: 'identity-1',
        idempotencyKey: `event:${decision}`,
      });

      expect(result.decision).toBe(decision);
      expect(appendSubjectEvent).toHaveBeenCalledWith(
        expect.objectContaining({ decision, idempotencyKey: `event:${decision}` }),
      );
    });
  }

  it('persists provider errors as non-clear instead of passing', async () => {
    screenSubject.mockRejectedValue(new Error('compliance_screening_timeout'));
    const { complianceScreeningService } = await import(
      '../../src/services/compliance-screening.service.js'
    );
    const result = await complianceScreeningService.screenSubject({
      subjectType: 'business',
      internalSubjectId: '22222222-2222-4222-8222-222222222222',
      identityReference: 'business-1',
      idempotencyKey: 'event:error',
    });
    expect(result).toMatchObject({
      decision: 'error',
      reasonCodes: ['compliance_screening_timeout'],
    });
  });

  it('replays an idempotent result without calling the provider', async () => {
    findSubjectByIdempotencyKey.mockResolvedValue({
      id: 'existing',
      subjectType: 'individual',
      decision: 'clear',
      expiresAt: new Date('2099-01-01'),
      idempotencyKey: 'event:replay',
    });
    const { complianceScreeningService } = await import(
      '../../src/services/compliance-screening.service.js'
    );
    const result = await complianceScreeningService.screenSubject({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      identityReference: 'identity-1',
      idempotencyKey: 'event:replay',
    });
    expect(result.id).toBe('existing');
    expect(screenSubject).not.toHaveBeenCalled();
  });

  it('accepts only unexpired clearance and rescreens expired clearance', async () => {
    findCurrentSubject.mockResolvedValueOnce({
      decision: 'clear',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const { complianceScreeningService } = await import(
      '../../src/services/compliance-screening.service.js'
    );
    await complianceScreeningService.ensureCurrentSubjectClear({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      identityReference: 'identity-1',
    });
    expect(screenSubject).not.toHaveBeenCalled();

    findCurrentSubject.mockResolvedValueOnce({
      decision: 'clear',
      expiresAt: new Date(Date.now() - 1),
    });
    screenSubject.mockResolvedValue(providerResult('clear'));
    await complianceScreeningService.ensureCurrentSubjectClear({
      subjectType: 'individual',
      internalSubjectId: '11111111-1111-4111-8111-111111111111',
      identityReference: 'identity-1',
    });
    expect(screenSubject).toHaveBeenCalledTimes(1);
  });
});
