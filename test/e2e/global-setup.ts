import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runMigrations } from '../../src/db/migrate.js';
import { seedDevIntegrator, DEV_INTEGRATOR } from '../../src/db/seed.js';

export default async function globalSetup(): Promise<void> {
  await runMigrations();
  await seedDevIntegrator();

  mkdirSync(resolve(process.cwd(), 'test/e2e/fixtures/sdk'), { recursive: true });
  cpSync(
    resolve(process.cwd(), 'dist/sdk/echo-ramp.js'),
    resolve(process.cwd(), 'test/e2e/fixtures/sdk/echo-ramp.js'),
  );

  const response = await fetch('http://127.0.0.1:3000/v1/server/sessions', {
    method: 'POST',
    headers: {
      'x-api-key': DEV_INTEGRATOR.apiKey,
      'idempotency-key': randomUUID(),
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      integrator_user_id: 'playwright_widget_user',
      direction: 'off_ramp',
      source_asset: 'RLUSD',
      target_asset: 'USD',
      amount: '1000.00',
      currency: 'USD',
      corridor: 'US',
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to create session: ${response.status} ${await response.text()}`);
  }

  const body = (await response.json()) as { client_token: string };
  writeFileSync(
    resolve(process.cwd(), 'test/e2e/fixtures/session-token.json'),
    JSON.stringify({ clientToken: body.client_token }),
  );
}
