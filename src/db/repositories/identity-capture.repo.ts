import type { QueryResultRow } from 'pg';

import type {
  IdentityCaptureProviderId,
  IdentityCaptureStatus,
  IdentityCaptureSubjectType,
} from '../../adapters/contracts/identity-capture.provider.js';
import { query } from '../client.js';

export interface IdentityCaptureRecord {
  id: string;
  subjectType: IdentityCaptureSubjectType;
  userId: string | null;
  accountId: string | null;
  provider: IdentityCaptureProviderId;
  providerSubjectId: string;
  providerExternalUserId: string | null;
  level: string | null;
  status: IdentityCaptureStatus;
  providerStatus: string | null;
  reviewAnswer: string | null;
  reviewRejectType: string | null;
  metadata: Record<string, unknown>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertIdentityCaptureInput {
  subjectType: IdentityCaptureSubjectType;
  internalSubjectId: string;
  provider: IdentityCaptureProviderId;
  providerSubjectId: string;
  providerExternalUserId?: string | null;
  level?: string | null;
  status: IdentityCaptureStatus;
  providerStatus?: string | null;
  reviewAnswer?: string | null;
  reviewRejectType?: string | null;
  metadata?: Record<string, unknown>;
}

function mapIdentityCapture(row: QueryResultRow): IdentityCaptureRecord {
  return {
    id: row.id,
    subjectType: row.subject_type,
    userId: row.user_id ?? null,
    accountId: row.account_id ?? null,
    provider: row.provider,
    providerSubjectId: row.provider_subject_id,
    providerExternalUserId: row.provider_external_user_id ?? null,
    level: row.level ?? null,
    status: row.status,
    providerStatus: row.provider_status ?? null,
    reviewAnswer: row.review_answer ?? null,
    reviewRejectType: row.review_reject_type ?? null,
    metadata: row.metadata ?? {},
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class IdentityCaptureRepository {
  async upsert(input: UpsertIdentityCaptureInput): Promise<IdentityCaptureRecord> {
    const isIndividual = input.subjectType === 'individual';
    const result = await query(
      `INSERT INTO identity_capture_records (
         subject_type, user_id, account_id, provider, provider_subject_id,
         provider_external_user_id, level, status, provider_status,
         review_answer, review_reject_type, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (${isIndividual ? 'provider, user_id' : 'provider, account_id'})
         WHERE subject_type = '${input.subjectType}'
       DO UPDATE SET
         provider_subject_id = EXCLUDED.provider_subject_id,
         provider_external_user_id =
           COALESCE(EXCLUDED.provider_external_user_id, identity_capture_records.provider_external_user_id),
         level = COALESCE(EXCLUDED.level, identity_capture_records.level),
         status = EXCLUDED.status,
         provider_status =
           COALESCE(EXCLUDED.provider_status, identity_capture_records.provider_status),
         review_answer =
           COALESCE(EXCLUDED.review_answer, identity_capture_records.review_answer),
         review_reject_type =
           COALESCE(EXCLUDED.review_reject_type, identity_capture_records.review_reject_type),
         metadata = identity_capture_records.metadata || EXCLUDED.metadata,
         version = identity_capture_records.version + 1,
         updated_at = NOW()
       RETURNING *`,
      [
        input.subjectType,
        isIndividual ? input.internalSubjectId : null,
        isIndividual ? null : input.internalSubjectId,
        input.provider,
        input.providerSubjectId,
        input.providerExternalUserId ?? null,
        input.level ?? null,
        input.status,
        input.providerStatus ?? null,
        input.reviewAnswer ?? null,
        input.reviewRejectType ?? null,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapIdentityCapture(result.rows[0]);
  }

  async findByUserId(
    userId: string,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureRecord | null> {
    return this.findOne(
      `SELECT * FROM identity_capture_records
       WHERE subject_type = 'individual' AND user_id = $1 AND provider = $2`,
      [userId, provider],
    );
  }

  async findByAccountId(
    accountId: string,
    provider: IdentityCaptureProviderId = 'sumsub',
  ): Promise<IdentityCaptureRecord | null> {
    return this.findOne(
      `SELECT * FROM identity_capture_records
       WHERE subject_type = 'business' AND account_id = $1 AND provider = $2`,
      [accountId, provider],
    );
  }

  async findByProviderSubjectId(
    provider: IdentityCaptureProviderId,
    providerSubjectId: string,
  ): Promise<IdentityCaptureRecord | null> {
    return this.findOne(
      `SELECT * FROM identity_capture_records
       WHERE provider = $1 AND provider_subject_id = $2`,
      [provider, providerSubjectId],
    );
  }

  private async findOne(sql: string, values: unknown[]): Promise<IdentityCaptureRecord | null> {
    const result = await query(sql, values);
    return result.rowCount === 0 ? null : mapIdentityCapture(result.rows[0]);
  }
}

export const identityCaptureRepo = new IdentityCaptureRepository();
