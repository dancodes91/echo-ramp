/**
 * Guards the seam between the SQL enums and the TypeScript enums.
 *
 * Drift here fails at runtime, on an INSERT, in the middle of a money movement
 * — the worst possible place to discover it. Comparing the two definitions
 * statically turns that into a test failure instead.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  AccountStatus,
  AccountType,
  ChainTransactionStatus,
  EarnPositionStatus,
  FiatAccountStatus,
  MovementDirection,
  MovementStatus,
  ProviderConnectionStatus,
  RailQuoteStatus,
  VerificationStatus,
  VerificationSubjectType,
  WalletActionKind,
  WebhookSource,
} from '../../src/types/index.js';

const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'src',
  'db',
  'migrations',
);

function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

function allMigrationSql(): string {
  return migrationFiles()
    .map((file) => readFileSync(join(migrationsDir, file), 'utf-8'))
    .join('\n');
}

/** Effective values after CREATE TYPE and later ALTER TYPE ... ADD VALUE migrations. */
function sqlEnumValues(typeName: string): string[] {
  const sql = allMigrationSql();
  const declaration = new RegExp(`CREATE TYPE ${typeName} AS ENUM\\s*\\(([^)]*)\\)`, 'i');
  const match = declaration.exec(sql);
  if (!match) {
    throw new Error(`No CREATE TYPE found for ${typeName}`);
  }
  const values = [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
  const additions = new RegExp(
    `ALTER TYPE ${typeName} ADD VALUE(?: IF NOT EXISTS)?\\s*'([^']+)'`,
    'gi',
  );
  for (const addition of sql.matchAll(additions)) {
    values.push(addition[1]);
  }
  return [...new Set(values)];
}

/** Values of a `CHECK (<column> IN (...))` constraint. Later migrations win. */
function sqlCheckValues(column: string): string[] {
  const sql = allMigrationSql();
  const constraint = new RegExp(`CHECK\\s*\\(\\s*${column} IN \\(([^)]*)\\)`, 'gi');
  const matches = [...sql.matchAll(constraint)];
  const match = matches.at(-1);
  if (!match) {
    throw new Error(`No CHECK ... IN constraint found for ${column}`);
  }
  return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
}

describe('SQL enums match their TypeScript counterparts', () => {
  const cases: Array<[string, string, Record<string, string>]> = [
    ['verification_status', 'VerificationStatus', VerificationStatus],
    ['verification_subject_type', 'VerificationSubjectType', VerificationSubjectType],
    ['provider_connection_status', 'ProviderConnectionStatus', ProviderConnectionStatus],
    ['movement_direction', 'MovementDirection', MovementDirection],
    ['movement_status', 'MovementStatus', MovementStatus],
    ['rail_quote_status', 'RailQuoteStatus', RailQuoteStatus],
    ['chain_transaction_status', 'ChainTransactionStatus', ChainTransactionStatus],
    ['fiat_account_status', 'FiatAccountStatus', FiatAccountStatus],
    ['earn_position_status', 'EarnPositionStatus', EarnPositionStatus],
    // Pre-existing types, included because 015-019 reference the tables they key.
    ['account_type', 'AccountType', AccountType],
    ['account_status', 'AccountStatus', AccountStatus],
  ];

  for (const [sqlType, tsName, tsEnum] of cases) {
    it(`${sqlType} matches ${tsName}`, () => {
      expect(sqlEnumValues(sqlType).sort()).toEqual(Object.values(tsEnum).sort());
    });
  }
});

describe('SQL CHECK lists match their TypeScript counterparts', () => {
  it('wallet_actions.kind matches WalletActionKind', () => {
    expect(sqlCheckValues('kind').sort()).toEqual(Object.values(WalletActionKind).sort());
  });

  it('webhook_inbox.source matches WebhookSource', () => {
    expect(sqlCheckValues('source').sort()).toEqual(Object.values(WebhookSource).sort());
  });
});

describe('migration file hygiene', () => {
  it('numbers migrations sequentially with no gaps or duplicates', () => {
    const versions = migrationFiles().map((file) => Number(file.slice(0, 3)));
    expect(versions).toEqual(versions.map((_, index) => index + 1));
  });

  it('stores every new crypto amount in NUMERIC(78,0) base units', () => {
    // DECIMAL(30,8) cannot hold an 18-decimal token amount, so a new money
    // column defined that way is a precision bug waiting to happen (rule 8).
    for (const file of migrationFiles().filter((name) => Number(name.slice(0, 3)) >= 15)) {
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      const amountColumns = [...sql.matchAll(/^\s+(\w*(?:amount|principal|balance)\w*)\s+(\S+)/gim)];
      for (const [, column, type] of amountColumns) {
        expect(`${file}:${column}:${type}`).toBe(`${file}:${column}:NUMERIC(78,`);
      }
    }
  });

  it('pairs every amount column with an explicit decimals column', () => {
    for (const file of migrationFiles().filter((name) => Number(name.slice(0, 3)) >= 15)) {
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      const hasAmount = /^\s+\w*(?:amount|principal|balance)\w*\s+NUMERIC/im.test(sql);
      if (hasAmount) {
        expect(sql).toMatch(/decimals\s+SMALLINT/i);
      }
    }
  });
});
