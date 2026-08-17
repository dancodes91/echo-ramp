import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';

/**
 * Requires Postgres (same DATABASE_URL as other integration tests).
 * Verifies UPDATE/DELETE on ledger_events are rejected by DB triggers.
 */
describe('ledger_events append-only', () => {
  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    await closePool();
  });

  it('rejects UPDATE and DELETE via triggers', async () => {
    const pool = getPool();

    await pool.query(`
      TRUNCATE
        ledger_events,
        orders,
        quotes,
        sessions,
        end_users,
        integrator_accounts
      CASCADE
    `);

    const integrator = await pool.query(
      `INSERT INTO integrator_accounts (name, api_key_hash, api_secret_encrypted, status)
       VALUES ('ledger-test', 'hash', 'secret', 'active')
       RETURNING id`,
    );
    const integratorId = integrator.rows[0].id as string;

    const user = await pool.query(
      `INSERT INTO end_users (integrator_id, integrator_user_id, status)
       VALUES ($1, 'ledger_user', 'active')
       RETURNING id`,
      [integratorId],
    );
    const userId = user.rows[0].id as string;

    const account = await pool.query(
      `INSERT INTO accounts (integrator_id, type, display_name, owner_user_id, status)
       VALUES ($1, 'personal', 'Personal', $2, 'active')
       RETURNING id`,
      [integratorId, userId],
    );
    const accountId = account.rows[0].id as string;

    const session = await pool.query(
      `INSERT INTO sessions (
         integrator_id, user_id, account_id, direction, source_asset, target_asset,
         amount_numeric, amount_currency, state, sub_status, corridor, idempotency_key, expires_at
       )
       VALUES (
         $1, $2, $3, 'off_ramp', 'RLUSD', 'USD',
         100, 'USD', 'kyc_pending', '{}'::jsonb, 'US', uuid_generate_v4(), NOW() + INTERVAL '1 day'
       )
       RETURNING id`,
      [integratorId, userId, accountId],
    );
    const sessionId = session.rows[0].id as string;

    const inserted = await pool.query(
      `INSERT INTO ledger_events (
         session_id, user_id, integrator_id, event_type, asset, amount,
         direction, counterparty, status
       )
       VALUES ($1, $2, $3, 'state_change', 'SESSION', 0, 'neutral', 'echo', 'completed')
       RETURNING id`,
      [sessionId, userId, integratorId],
    );
    const eventId = inserted.rows[0].id as string;

    await expect(
      pool.query(`UPDATE ledger_events SET amount = 1 WHERE id = $1`, [eventId]),
    ).rejects.toThrow(/append-only/i);

    await expect(pool.query(`DELETE FROM ledger_events WHERE id = $1`, [eventId])).rejects.toThrow(
      /append-only/i,
    );

    const stillThere = await pool.query(`SELECT id FROM ledger_events WHERE id = $1`, [eventId]);
    expect(stillThere.rowCount).toBe(1);
  });
});
