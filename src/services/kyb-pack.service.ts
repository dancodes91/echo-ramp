import { isDeepStrictEqual } from 'node:util';

import { AppError } from '../errors/app.error.js';
import { ValidationError } from '../errors/validation.error.js';
import { kybPackRepo } from '../db/repositories/kyb-pack.repo.js';
import { businessKybRepo } from '../db/repositories/business-kyb.repo.js';
import { contactEmailFromPack, type KybPackView } from '../domain/kyb-pack.js';
import { kybPackSubmitSchema, type KybPackDraft } from '../schemas/kyb-pack.schema.js';
import { AccountAccessRole } from '../types/index.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import { businessKybService } from './business-kyb.service.js';
import { complianceScreeningService } from './compliance-screening.service.js';

export class KybPackError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'KybPackError';
  }
}

function toView(accountId: string, row: Awaited<ReturnType<typeof kybPackRepo.findByAccountId>>): KybPackView {
  if (!row) {
    return {
      account_id: accountId,
      status: 'draft',
      pack: {},
      submitted_at: null,
      updated_at: new Date(0).toISOString(),
    };
  }
  return {
    account_id: row.accountId,
    status: row.status,
    pack: row.pack,
    submitted_at: row.submittedAt?.toISOString() ?? null,
    updated_at: row.updatedAt.toISOString(),
  };
}

export class KybPackService {
  async getView(input: { userId: string; accountId: string }): Promise<KybPackView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const row = await kybPackRepo.findByAccountId(input.accountId);
    return toView(input.accountId, row);
  }

  async contactEmail(accountId: string): Promise<string | null> {
    const row = await kybPackRepo.findByAccountId(accountId);
    return contactEmailFromPack(row?.pack);
  }

  async upsert(input: {
    userId: string;
    accountId: string;
    pack: KybPackDraft;
    submit?: boolean;
  }): Promise<KybPackView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    const existing = await kybPackRepo.findByAccountId(input.accountId);
    const merged: KybPackDraft = { ...(existing?.pack ?? {}), ...input.pack };

    if (existing?.status === 'submitted') {
      if (!isDeepStrictEqual(existing.pack, merged)) {
        throw new KybPackError(
          'kyb_pack_already_submitted',
          'Submitted business details are immutable; start a reviewed amendment instead',
          409,
        );
      }
      if (input.submit) {
        await this.tryForwardToPartner(input.accountId);
      }
      return toView(input.accountId, existing);
    }

    if (input.submit) {
      const parsed = kybPackSubmitSchema.safeParse(merged);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.errors[0]?.message ?? 'KYB pack is incomplete', {
          issues: parsed.error.errors,
        });
      }
      const saved = await kybPackRepo.upsert({
        accountId: input.accountId,
        status: 'submitted',
        pack: parsed.data,
        submittedAt: new Date(),
      });
      await auditService.record({
        actorType: 'user',
        actorId: input.userId,
        action: 'kyb_pack.submitted',
        resourceType: 'account',
        resourceId: input.accountId,
        changes: { legal_name: parsed.data.legalBusinessName },
      });
      await complianceScreeningService.screenSubject({
        subjectType: 'business',
        internalSubjectId: input.accountId,
        identityReference: input.accountId,
        idempotencyKey: `kyb-pack:${input.accountId}:${saved.submittedAt?.toISOString() ?? 'submitted'}`,
      });
      await this.tryForwardToPartner(input.accountId);
      return toView(input.accountId, saved);
    }

    const saved = await kybPackRepo.upsert({
      accountId: input.accountId,
      status: 'draft',
      pack: merged,
      submittedAt: existing?.submittedAt ?? null,
    });
    return toView(input.accountId, saved);
  }

  private async tryForwardToPartner(accountId: string): Promise<void> {
    const application = await businessKybRepo.findByAccountId(accountId);
    if (!application) {
      return;
    }
    await businessKybService.submitEchoPackIfReady(application.id);
  }
}

export const kybPackService = new KybPackService();
