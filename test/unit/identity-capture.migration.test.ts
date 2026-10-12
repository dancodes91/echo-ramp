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
    '026_identity_capture.sql',
  ),
  'utf8',
);

describe('identity capture migration', () => {
  it('uses internal subject ids and provider references rather than provider ids as primary keys', () => {
    expect(migration).toMatch(/id\s+UUID PRIMARY KEY/);
    expect(migration).toMatch(/user_id\s+UUID REFERENCES end_users/);
    expect(migration).toMatch(/account_id\s+UUID REFERENCES accounts/);
    expect(migration).toMatch(/provider_subject_id\s+VARCHAR/);
    expect(migration).toMatch(/UNIQUE \(provider, provider_subject_id\)/);
  });

  it('keeps identity capture separate from rail provider connections', () => {
    expect(migration).toContain('CREATE TABLE identity_capture_records');
    expect(migration).not.toMatch(/INSERT INTO provider_connections/i);
    expect(migration).not.toMatch(/REFERENCES provider_connections/i);
  });

  it('backfills personal and business Sumsub compatibility records', () => {
    expect(migration).toMatch(/FROM sumsub_kyc_profiles/);
    expect(migration).toMatch(/FROM business_kyb_applications/);
    expect(migration.match(/ON CONFLICT DO NOTHING/g)).toHaveLength(2);
  });

  it('stores normalized metadata instead of legacy raw snapshots', () => {
    expect(migration).toMatch(/metadata\s+JSONB/);
    expect(migration).not.toMatch(/raw_snapshot\s+JSONB/);
  });
});
