import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'src',
    'db',
    'migrations',
    '028_compliance_screening.sql',
  ),
  'utf8',
);

describe('compliance screening migration', () => {
  it('stores authoritative subject decisions and transfer-bound address decisions', () => {
    expect(migration).toContain('CREATE TABLE compliance_subject_screenings');
    expect(migration).toContain('CREATE TABLE wallet_address_screenings');
    expect(migration).toMatch(/transfer_id\s+UUID NOT NULL REFERENCES transfers/);
    expect(migration).toContain('idempotency_key');
    expect(migration).toContain('expires_at');
  });

  it('preserves append-only screening history', () => {
    expect(migration).toContain('CREATE TABLE compliance_screening_events');
    expect(migration).toContain('compliance_screening_events_immutable');
    expect(migration).toContain('wallet_address_screenings_immutable');
    expect(migration).toMatch(/BEFORE UPDATE OR DELETE/);
  });
});
