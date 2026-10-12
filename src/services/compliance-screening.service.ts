import { z } from 'zod';

import { getComplianceScreeningProvider } from '../adapters/compliance-screening.adapter.js';
import type {
  NormalizedScreeningResult,
  ScreeningDecision,
  ScreeningSubjectType,
} from '../adapters/contracts/compliance-screening.provider.js';
import { config } from '../config/index.js';
import {
  complianceScreeningRepo,
  type AddressScreeningRecord,
  type SubjectScreeningRecord,
} from '../db/repositories/compliance-screening.repo.js';
import { AppError } from '../errors/app.error.js';
import { auditService } from './audit.service.js';

const resultSchema = z.object({
  provider: z.enum(['stub', 'unavailable']),
  decision: z.enum(['clear', 'review', 'blocked', 'pending', 'error']),
  providerReference: z.string().nullable(),
  reasonCodes: z.array(z.string()),
  screenedAt: z.date(),
  expiresAt: z.date(),
});

export class ComplianceScreeningError extends AppError {
  constructor(
    code: string,
    message: string,
    details: Record<string, unknown>,
  ) {
    super(code, message, 422, undefined, details);
    this.name = 'ComplianceScreeningError';
  }
}

async function withTimeout<T>(operation: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('compliance_screening_timeout')),
          config.SCREENING_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isCurrentClear(
  record: SubjectScreeningRecord | null,
  now = new Date(),
): record is SubjectScreeningRecord {
  return record?.decision === 'clear' && record.expiresAt.getTime() > now.getTime();
}

function safeProviderError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return [
    'compliance_screening_timeout',
    'compliance_screening_provider_unavailable',
    'compliance_screening_malformed_response',
  ].includes(message)
    ? message
    : 'compliance_screening_provider_error';
}

export class ComplianceScreeningService {
  async screenSubject(input: {
    subjectType: ScreeningSubjectType;
    internalSubjectId: string;
    identityReference: string;
    idempotencyKey: string;
  }): Promise<SubjectScreeningRecord> {
    const replay = await complianceScreeningRepo.findSubjectByIdempotencyKey(input.idempotencyKey);
    if (replay) return replay;

    const provider = getComplianceScreeningProvider();
    let normalized: NormalizedScreeningResult;
    try {
      const result = await withTimeout(
        provider.screenSubject({ ...input, checks: ['sanctions', 'pep'] }),
      );
      const parsed = resultSchema.safeParse(result);
      if (!parsed.success || parsed.data.expiresAt <= parsed.data.screenedAt) {
        throw new Error('compliance_screening_malformed_response');
      }
      normalized = parsed.data;
    } catch (error) {
      const screenedAt = new Date();
      normalized = {
        provider: provider.provider,
        decision: 'error',
        providerReference: null,
        reasonCodes: [safeProviderError(error)],
        screenedAt,
        expiresAt: screenedAt,
      };
    }

    const saved = await complianceScreeningRepo.saveSubject({
      subjectType: input.subjectType,
      userId: input.subjectType === 'individual' ? input.internalSubjectId : null,
      accountId: input.subjectType === 'business' ? input.internalSubjectId : null,
      ...normalized,
      reasonCodes: [...normalized.reasonCodes],
      idempotencyKey: input.idempotencyKey,
    });
    await complianceScreeningRepo.appendSubjectEvent(saved);
    await auditService.record({
      actorType: 'system',
      action: 'compliance.subject_screened',
      resourceType: input.subjectType === 'individual' ? 'user' : 'account',
      resourceId: input.internalSubjectId,
      changes: {
        decision: saved.decision,
        provider: saved.provider,
        reason_codes: saved.reasonCodes,
        expires_at: saved.expiresAt.toISOString(),
      },
    });
    return saved;
  }

  async ensureCurrentSubjectClear(input: {
    subjectType: ScreeningSubjectType;
    internalSubjectId: string;
    identityReference: string;
  }): Promise<SubjectScreeningRecord> {
    const current = await complianceScreeningRepo.findCurrentSubject(
      input.subjectType,
      input.internalSubjectId,
    );
    if (isCurrentClear(current)) return current;

    const bucket = Math.floor(Date.now() / config.SCREENING_CURRENT_TTL_MS);
    const screened = await this.screenSubject({
      ...input,
      idempotencyKey: `ongoing:${input.subjectType}:${input.internalSubjectId}:${bucket}`,
    });
    this.assertClear(screened.decision, {
      subject_type: input.subjectType,
      subject_id: input.internalSubjectId,
    });
    return screened;
  }

  async getCurrentSubject(
    subjectType: ScreeningSubjectType,
    internalSubjectId: string,
  ): Promise<SubjectScreeningRecord | null> {
    return complianceScreeningRepo.findCurrentSubject(subjectType, internalSubjectId);
  }

  async screenAddress(input: {
    transferId: string;
    chain: string;
    address: string;
    role: 'source' | 'destination';
  }): Promise<AddressScreeningRecord> {
    const idempotencyKey = [
      'address',
      input.transferId,
      input.role,
      input.chain.toLowerCase(),
      input.address.toLowerCase(),
    ].join(':');
    const replay = await complianceScreeningRepo.findAddressByIdempotencyKey(idempotencyKey);
    if (replay) {
      this.assertAddressClear(replay);
      return replay;
    }

    const provider = getComplianceScreeningProvider();
    let normalized: NormalizedScreeningResult;
    try {
      const result = await withTimeout(provider.screenAddress({ ...input, idempotencyKey }));
      const parsed = resultSchema.safeParse(result);
      if (!parsed.success || parsed.data.expiresAt <= parsed.data.screenedAt) {
        throw new Error('compliance_screening_malformed_response');
      }
      normalized = parsed.data;
    } catch (error) {
      const screenedAt = new Date();
      normalized = {
        provider: provider.provider,
        decision: 'error',
        providerReference: null,
        reasonCodes: [safeProviderError(error)],
        screenedAt,
        expiresAt: screenedAt,
      };
    }
    const saved = await complianceScreeningRepo.appendAddress({
      transferId: input.transferId,
      chain: input.chain.toLowerCase(),
      address: input.address,
      addressRole: input.role,
      ...normalized,
      reasonCodes: [...normalized.reasonCodes],
      idempotencyKey,
    });
    await auditService.record({
      actorType: 'system',
      action: 'compliance.wallet_address_screened',
      resourceType: 'transfer',
      resourceId: input.transferId,
      changes: {
        decision: saved.decision,
        provider: saved.provider,
        chain: saved.chain,
        address_role: saved.addressRole,
      },
    });
    this.assertAddressClear(saved);
    return saved;
  }

  private assertAddressClear(record: AddressScreeningRecord): void {
    this.assertClear(record.decision, {
      transfer_id: record.transferId,
      chain: record.chain,
      address_role: record.addressRole,
    });
  }

  private assertClear(decision: ScreeningDecision, details: Record<string, unknown>): void {
    if (decision !== 'clear') {
      throw new ComplianceScreeningError(
        'compliance_screening_not_clear',
        'Compliance screening has not produced a current clearance',
        { ...details, decision },
      );
    }
  }
}

export const complianceScreeningService = new ComplianceScreeningService();
