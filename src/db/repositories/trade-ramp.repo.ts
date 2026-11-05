import { getPool } from '../client.js';

export interface TradeRampRecord {
  id: string;
  usdCents: string;
  status: string;
  provider: string;
  createdAt: string;
}

function cents(value: string): string {
  return String(value).split('.')[0] || '0';
}

export const tradeRampRepo = {
  async insert(input: { tradeId: string; userId: string; usdCents: string }): Promise<TradeRampRecord> {
    const result = await getPool().query<{
      id: string;
      usd_cents: string;
      status: string;
      provider: string;
      created_at: Date;
    }>(
      `INSERT INTO trade_ramp_records (trade_id, provider, usd_cents, status, created_by_user_id)
       VALUES ($1, 'n3xt', $2, 'unverified', $3)
       RETURNING id, usd_cents::text, status, provider, created_at`,
      [input.tradeId, input.usdCents, input.userId],
    );
    const row = result.rows[0];
    return {
      id: row.id,
      usdCents: cents(row.usd_cents),
      status: row.status,
      provider: row.provider,
      createdAt: row.created_at.toISOString(),
    };
  },

  async list(tradeId: string): Promise<TradeRampRecord[]> {
    const result = await getPool().query<{
      id: string;
      usd_cents: string;
      status: string;
      provider: string;
      created_at: Date;
    }>(
      `SELECT id, usd_cents::text, status, provider, created_at
       FROM trade_ramp_records
       WHERE trade_id = $1
       ORDER BY created_at ASC`,
      [tradeId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      usdCents: cents(row.usd_cents),
      status: row.status,
      provider: row.provider,
      createdAt: row.created_at.toISOString(),
    }));
  },
};
