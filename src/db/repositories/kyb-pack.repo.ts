import type { QueryResultRow } from 'pg';

import type { AccountKybPack, KybPackStatus } from '../../domain/kyb-pack.js';
import type { KybPackDraft } from '../../schemas/kyb-pack.schema.js';
import { query } from '../client.js';

function mapKybPack(row: QueryResultRow): AccountKybPack {
  return {
    id: row.id,
    accountId: row.account_id,
    status: row.status as KybPackStatus,
    pack: (row.pack ?? {}) as KybPackDraft,
    submittedAt: row.submitted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class KybPackRepository {
  async findByAccountId(accountId: string): Promise<AccountKybPack | null> {
    const result = await query('SELECT * FROM account_kyb_packs WHERE account_id = $1', [accountId]);
    if (result.rowCount === 0) {
      return null;
    }
    return mapKybPack(result.rows[0]);
  }

  async upsert(input: {
    accountId: string;
    status: KybPackStatus;
    pack: KybPackDraft;
    submittedAt?: Date | null;
  }): Promise<AccountKybPack> {
    const result = await query(
      `INSERT INTO account_kyb_packs (account_id, status, pack, submitted_at)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (account_id) DO UPDATE SET
         status = EXCLUDED.status,
         pack = EXCLUDED.pack,
         submitted_at = COALESCE(EXCLUDED.submitted_at, account_kyb_packs.submitted_at),
         updated_at = NOW()
       RETURNING *`,
      [
        input.accountId,
        input.status,
        JSON.stringify(input.pack),
        input.submittedAt ?? null,
      ],
    );
    return mapKybPack(result.rows[0]);
  }
}

export const kybPackRepo = new KybPackRepository();
