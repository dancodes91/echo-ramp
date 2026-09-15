import { hashApiKey } from '../lib/crypto.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { generateIntegratorCredentials, apiKeyPrefix } from '../lib/integrator-credentials.js';
import {
  RHEZA_PLATFORM_INTEGRATOR_ID,
  RHEZA_PLATFORM_INTEGRATOR_NAME,
} from '../lib/platform-integrator.js';
import { encryptSecret } from '../lib/secret-box.js';
import { closePool, getPool } from './client.js';
import { integratorsRepo } from './repositories/integrators.repo.js';
import { pathToFileURL } from 'node:url';

/** Stub-only Server API credentials for local Ramp Console / HMAC tests. */
export const DEV_INTEGRATOR = {
  name: 'Dev Integrator',
  apiKey: 'echo_dev_api_key',
  apiSecret: 'echo_dev_api_secret',
} as const;

export async function seedDevIntegrator(): Promise<void> {
  const pool = getPool();

  const existing = await pool.query(
    'SELECT id FROM integrator_accounts WHERE api_key_hash = $1',
    [hashApiKey(DEV_INTEGRATOR.apiKey)],
  );

  if ((existing.rowCount ?? 0) > 0) {
    return;
  }

  await integratorsRepo.create({
    name: DEV_INTEGRATOR.name,
    apiKeyHash: hashApiKey(DEV_INTEGRATOR.apiKey),
    apiSecretEncrypted: encryptSecret(DEV_INTEGRATOR.apiSecret),
    apiKeyPrefix: apiKeyPrefix(DEV_INTEGRATOR.apiKey),
    revenueShareBps: 0,
  });
}

export async function seedPlatformIntegrator(): Promise<void> {
  const existing = await integratorsRepo.findById(RHEZA_PLATFORM_INTEGRATOR_ID);
  if (existing) {
    return;
  }

  const credentials = generateIntegratorCredentials();
  await integratorsRepo.create({
    id: RHEZA_PLATFORM_INTEGRATOR_ID,
    name: RHEZA_PLATFORM_INTEGRATOR_NAME,
    apiKeyHash: credentials.apiKeyHash,
    apiSecretEncrypted: encryptSecret(credentials.apiSecret),
    apiKeyPrefix: credentials.apiKeyPrefix,
    revenueShareBps: 0,
  });
}

async function main(): Promise<void> {
  await seedPlatformIntegrator();
  console.log(`Seeded ${RHEZA_PLATFORM_INTEGRATOR_NAME}`);
  console.log(`  PLATFORM_INTEGRATOR_ID=${RHEZA_PLATFORM_INTEGRATOR_ID}`);

  if (isStubMode()) {
    await seedDevIntegrator();
    console.log('Seeded stub Dev Integrator (Server API, Ramp Console only)');
    console.log(`  API key:    ${DEV_INTEGRATOR.apiKey}`);
    console.log(`  API secret: ${DEV_INTEGRATOR.apiSecret}`);
  }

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
