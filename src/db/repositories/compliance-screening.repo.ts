import type { QueryResultRow } from 'pg';

import type {
  ScreeningDecision,
  ScreeningProviderId,
  ScreeningSubjectType,
} from '../../adapters/contracts/compliance-screening.provider.js';
import { query } from '../client.js';

export interface SubjectScreeningRecord {
  id: string;
  subjectType: ScreeningSubjectType;
  userId: string | null;
  accountId: string | null;
  provider: ScreeningProviderId;
  providerReference: string | null;
  decision: ScreeningDecision;
  reasonCodes: string[];
  screenedAt: Date;
  expiresAt: Date;
  idempotencyKey: string;
}

export interface AddressScreeningRecord {
  id: string;
  transferId: string;
  chain: string;
  address: string;
  addressRole: 'source' | 'destination';
  provider: ScreeningProviderId;
  providerReference: string | null;
  decision: ScreeningDecision;
  reasonCodes: string[];
  screenedAt: Date;
  expiresAt: Date;
  idempotencyKey: string;
}

function mapSubject(row: QueryResultRow): SubjectScreeningRecord {
  return {
    id: row.id,
    subjectType: row.subject_type,
    userId: row.user_id ?? null,
    accountId: row.account_id ?? null,
    provider: row.provider,
    providerReference: row.provider_reference ?? null,
    decision: row.decision,
    reasonCodes: row.reason_codes ?? [],
    screenedAt: row.screened_at,
    expiresAt: row.expires_at,
    idempotencyKey: row.idempotency_key,
  };
}

function mapAddress(row: QueryResultRow): AddressScreeningRecord {
  return {
    id: row.id,
    transferId: row.transfer_id,
    chain: row.chain,
    address: row.address,
    addressRole: row.address_role,
    provider: row.provider,
    providerReference: row.provider_reference ?? null,
    decision: row.decision,
    reasonCodes: row.reason_codes ?? [],
    screenedAt: row.screened_at,
    expiresAt: row.expires_at,
    idempotencyKey: row.idempotency_key,
  };
}

export class ComplianceScreeningRepository {
  async findCurrentSubject(
    subjectType: ScreeningSubjectType,
    internalSubjectId: string,
  ): Promise<SubjectScreeningRecord | null> {
    const column = subjectType === 'individual' ? 'user_id' : 'account_id';
    const result = await query(
      `SELECT * FROM compliance_subject_screenings
       WHERE subject_type = $1 AND ${column} = $2`,
      [subjectType, internalSubjectId],
    );
    return result.rowCount === 0 ? null : mapSubject(result.rows[0]);
  }

  async findSubjectByIdempotencyKey(key: string): Promise<SubjectScreeningRecord | null> {
    const result = await query(
      `SELECT id, subject_type, user_id, account_id, provider, provider_reference,
              decision, reason_codes, screened_at, expires_at, idempotency_key
       FROM compliance_screening_events
       WHERE idempotency_key = $1 AND subject_type IS NOT NULL`,
      [key],
    );
    return result.rowCount === 0 ? null : mapSubject(result.rows[0]);
  }

  async saveSubject(input: Omit<SubjectScreeningRecord, 'id'>): Promise<SubjectScreeningRecord> {
    const isIndividual = input.subjectType === 'individual';
    const result = await query(
      `INSERT INTO compliance_subject_screenings (
         subject_type, user_id, account_id, provider, provider_reference,
         decision, reason_codes, screened_at, expires_at, idempotency_key
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (${isIndividual ? 'user_id' : 'account_id'})
         WHERE subject_type = '${input.subjectType}'
       DO UPDATE SET provider = EXCLUDED.provider,
         provider_reference = EXCLUDED.provider_reference,
         decision = EXCLUDED.decision,
         reason_codes = EXCLUDED.reason_codes,
         screened_at = EXCLUDED.screened_at,
         expires_at = EXCLUDED.expires_at,
         idempotency_key = EXCLUDED.idempotency_key,
         updated_at = NOW()
       RETURNING *`,
      [
        input.subjectType,
        isIndividual ? input.userId : null,
        isIndividual ? null : input.accountId,
        input.provider,
        input.providerReference,
        input.decision,
        JSON.stringify(input.reasonCodes),
        input.screenedAt,
        input.expiresAt,
        input.idempotencyKey,
      ],
    );
    return mapSubject(result.rows[0]);
  }

  async appendSubjectEvent(record: SubjectScreeningRecord): Promise<void> {
    await query(
      `INSERT INTO compliance_screening_events (
         screening_id, subject_type, user_id, account_id, provider,
         provider_reference, decision, reason_codes, idempotency_key,
         screened_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        record.id,
        record.subjectType,
        record.userId,
        record.accountId,
        record.provider,
        record.providerReference,
        record.decision,
        JSON.stringify(record.reasonCodes),
        record.idempotencyKey,
        record.screenedAt,
        record.expiresAt,
      ],
    );
  }

  async findAddressByIdempotencyKey(key: string): Promise<AddressScreeningRecord | null> {
    const result = await query(
      'SELECT * FROM wallet_address_screenings WHERE idempotency_key = $1',
      [key],
    );
    return result.rowCount === 0 ? null : mapAddress(result.rows[0]);
  }

  async appendAddress(input: Omit<AddressScreeningRecord, 'id'>): Promise<AddressScreeningRecord> {
    const result = await query(
      `INSERT INTO wallet_address_screenings (
         transfer_id, chain, address, address_role, provider, provider_reference,
         decision, reason_codes, idempotency_key, screened_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        input.transferId,
        input.chain,
        input.address,
        input.addressRole,
        input.provider,
        input.providerReference,
        input.decision,
        JSON.stringify(input.reasonCodes),
        input.idempotencyKey,
        input.screenedAt,
        input.expiresAt,
      ],
    );
    if (result.rowCount === 0) {
      const replay = await this.findAddressByIdempotencyKey(input.idempotencyKey);
      if (!replay) throw new Error('screening_replay_not_found');
      return replay;
    }
    const record = mapAddress(result.rows[0]);
    await query(
      `INSERT INTO compliance_screening_events (
         transfer_id, chain, address, address_role, provider, provider_reference,
         decision, reason_codes, idempotency_key, screened_at, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        record.transferId,
        record.chain,
        record.address,
        record.addressRole,
        record.provider,
        record.providerReference,
        record.decision,
        JSON.stringify(record.reasonCodes),
        record.idempotencyKey,
        record.screenedAt,
        record.expiresAt,
      ],
    );
    return record;
  }
}

export const complianceScreeningRepo = new ComplianceScreeningRepository();
