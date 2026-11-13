import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closePool, getPool } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { auditService } from '../../src/services/audit.service.js';

/**
 * Requires Postgres (same DATABASE_URL as other integration tests).
 */
describe('audit_logs write path', () => {
  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    await closePool();
  });

  it('inserts via auditService and rejects UPDATE/DELETE', async () => {
    const pool = getPool();

    await pool.query(`TRUNCATE audit_logs CASCADE`);

    const row = await auditService.record({
      actorType: 'integrator',
      actorId: '00000000-0000-4000-8000-000000000001',
      action: 'session.created',
      resourceType: 'session',
      resourceId: '00000000-0000-4000-8000-000000000002',
      changes: {
        direction: 'off_ramp',
        access_token: 'should-not-persist',
      },
    });

    expect(row).not.toBeNull();
    expect(row!.action).toBe('session.created');
    expect(row!.changes.access_token).toBe('[redacted]');
    expect(row!.changes.direction).toBe('off_ramp');

    await expect(
      pool.query(`UPDATE audit_logs SET action = 'tampered' WHERE id = $1`, [row!.id]),
    ).rejects.toThrow(/append-only/i);

    await expect(pool.query(`DELETE FROM audit_logs WHERE id = $1`, [row!.id])).rejects.toThrow(
      /append-only/i,
    );

    const stillThere = await pool.query(`SELECT id, changes FROM audit_logs WHERE id = $1`, [
      row!.id,
    ]);
    expect(stillThere.rowCount).toBe(1);
    expect(stillThere.rows[0].changes.access_token).toBe('[redacted]');
  });

  it('persists rows from the shared admin key, whose actor id is not a UUID', async () => {
    const row = await auditService.record({
      actorType: 'admin',
      actorId: 'admin-api-key',
      action: 'n3xt.linked',
      resourceType: 'account',
      resourceId: '00000000-0000-4000-8000-000000000003',
      changes: { credential_alias: 'rheza_a' },
    });

    expect(row).not.toBeNull();
    expect(row!.actorId).toBeNull();
    expect(row!.changes).toEqual({ credential_alias: 'rheza_a', actor_label: 'admin-api-key' });
  });
});
