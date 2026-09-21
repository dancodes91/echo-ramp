import { hashApiKey } from '../lib/crypto.js';
import { encryptSecret } from '../lib/secret-box.js';
import { closePool, getPool } from './client.js';
import { integratorsRepo } from './repositories/integrators.repo.js';
import { pathToFileURL } from 'node:url';

/** Dev-only seed: one integrator with documented API credentials. */
export const DEV_INTEGRATOR = {
  name: 'Dev Integrator',
  apiKey: 'echo_dev_api_key',
  apiSecret: 'echo_dev_api_secret',
} as const;

/**
 * Stable first-party tenant for `/platform` Privy logins.
 * Set PLATFORM_INTEGRATOR_ID to this UUID in sandbox/live env.
 */
export const RHEZA_PLATFORM_INTEGRATOR_ID = '11111111-1111-4111-8111-111111111111';

export const RHEZA_PLATFORM_INTEGRATOR = {
  id: RHEZA_PLATFORM_INTEGRATOR_ID,
  name: 'Rheza Platform',
} as const;

export async function seedDevIntegrator(): Promise<void> {
  const pool = getPool();

  const existing = await pool.query(
    'SELECT id FROM integrator_accounts WHERE api_key_hash = $1',
    [hashApiKey(DEV_INTEGRATOR.apiKey)],
  );

  if ((existing.rowCount ?? 0) === 0) {
    await integratorsRepo.create({
      name: DEV_INTEGRATOR.name,
      apiKeyHash: hashApiKey(DEV_INTEGRATOR.apiKey),
      apiKeyPrefix: DEV_INTEGRATOR.apiKey.slice(0, 12),
      apiSecretEncrypted: encryptSecret(DEV_INTEGRATOR.apiSecret),
      revenueShareBps: 0,
    });
  }

  await seedPlatformIntegrator();
}

export async function seedPlatformIntegrator(): Promise<void> {
  const pool = getPool();
  const existing = await pool.query('SELECT id FROM integrator_accounts WHERE id = $1', [
    RHEZA_PLATFORM_INTEGRATOR_ID,
  ]);
  if ((existing.rowCount ?? 0) > 0) {
    return;
  }

  const mintedKey = `echo_ak_platform_seed_${RHEZA_PLATFORM_INTEGRATOR_ID.slice(0, 8)}`;
  const mintedSecret = `echo_as_platform_seed_${RHEZA_PLATFORM_INTEGRATOR_ID.slice(0, 8)}`;
  await integratorsRepo.create({
    id: RHEZA_PLATFORM_INTEGRATOR_ID,
    name: RHEZA_PLATFORM_INTEGRATOR.name,
    apiKeyHash: hashApiKey(mintedKey),
    apiKeyPrefix: mintedKey.slice(0, 12),
    apiSecretEncrypted: encryptSecret(mintedSecret),
    revenueShareBps: 0,
  });
}

async function main(): Promise<void> {
  await seedDevIntegrator();
  console.log('Seeded dev integrator');
  console.log(`  API key:    ${DEV_INTEGRATOR.apiKey}`);
  console.log(`  API secret: ${DEV_INTEGRATOR.apiSecret}`);
  console.log('Seeded Rheza Platform integrator');
  console.log(`  PLATFORM_INTEGRATOR_ID=${RHEZA_PLATFORM_INTEGRATOR_ID}`);
  await closePool();
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
