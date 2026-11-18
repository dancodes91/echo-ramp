import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';

import { config } from './config/index.js';
import { runStartupChecks } from './config/startup-checks.js';
import { query } from './db/client.js';
import { registerAdminAuth } from './middleware/admin-auth.js';
import { registerAuthMiddleware, registerRawBodyParser } from './middleware/auth.js';
import { registerClientRateLimit } from './middleware/client-rate-limit.js';
import { registerErrorHandler } from './middleware/errors.js';
import { registerIdempotencyMiddleware } from './middleware/idempotency.js';
import { registerNonCustodyGuard } from './middleware/non-custody-guard.js';
import { registerRequestContext } from './middleware/request-context.js';
import { loggerOptions } from './lib/logger.js';
import { getRedisClient } from './queue/client.js';

import { adminRoutes } from './api/admin/admin.js';
import { serverSessionRoutes } from './api/server/sessions.js';
import { serverAccountRoutes } from './api/server/accounts.js';
import { serverUserRoutes } from './api/server/users.js';
import { serverWebhookRoutes } from './api/server/webhooks.js';

import { privyAuthRoutes } from './api/auth/privy.js';

import { clientSessionRoutes } from './api/client/session.js';
import { clientAccountRoutes } from './api/client/accounts.js';
import { clientBusinessApplicationRoutes } from './api/client/business-applications.js';
import { clientKycRoutes } from './api/client/kyc.js';
import { clientWalletRoutes } from './api/client/wallets.js';
import { clientBankRoutes } from './api/client/bank.js';
import { clientQuoteRoutes } from './api/client/quotes.js';
import { clientOrderRoutes } from './api/client/orders.js';
import { clientTransferRoutes } from './api/client/transfers.js';
import { clientActivityRoutes } from './api/client/activity.js';
import { clientBusinessPaymentRoutes } from './api/client/business-payments.js';
import { clientRailRoutes } from './api/client/rails.js';
import { clientSafeRoutes } from './api/client/safes.js';
import { clientWorkspaceRoutes } from './api/client/workspaces.js';

import { sumsubWebhookRoutes } from './api/webhooks/sumsub.js';
import { privyWebhookRoutes } from './api/webhooks/privy.js';
import { honeycoinWebhookRoutes } from './api/webhooks/honeycoin.js';
import { aveniaWebhookRoutes } from './api/webhooks/avenia.js';
import { onmetaWebhookRoutes } from './api/webhooks/onmeta.js';
import { lydiamWebhookRoutes } from './api/webhooks/lydiam.js';
import { bcbWebhookRoutes } from './api/webhooks/bcb.js';
import { bankAggregatorWebhookRoutes } from './api/webhooks/bank-aggregator.js';
import { devDemoRoutes } from './api/dev/demo.js';
import { devDocumentStorageRoutes } from './api/dev/document-storage.js';
import { isStubMode } from './lib/adapter-mode.js';

export async function buildApp(): Promise<FastifyInstance> {
  // Before anything binds a port: refuse to start on a configuration that
  // would serve a degraded money path (rule 6).
  runStartupChecks();

  const app = Fastify({
    logger: loggerOptions,
    requestIdHeader: 'x-request-id',
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(cors, {
    origin: config.NODE_ENV === 'production' ? false : true,
  });

  await app.register(helmet);
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
  });

  registerRawBodyParser(app);
  registerNonCustodyGuard(app);
  registerAuthMiddleware(app);
  registerAdminAuth(app);
  registerClientRateLimit(app);
  registerRequestContext(app);
  registerIdempotencyMiddleware(app);
  registerErrorHandler(app);

  app.get('/health', async (_request, reply) => {
    const checks: Record<string, 'ok' | 'error'> = {};

    try {
      await query('SELECT 1');
      checks.database = 'ok';
    } catch {
      checks.database = 'error';
    }

    if (config.QUEUE_ENABLED) {
      try {
        const redis = getRedisClient();
        if (redis.status !== 'ready') {
          await redis.connect();
        }
        await redis.ping();
        checks.redis = 'ok';
      } catch {
        checks.redis = 'error';
      }
    }

    const healthy = Object.values(checks).every((value) => value === 'ok');

    return reply.status(healthy ? 200 : 503).send({
      status: healthy ? 'ok' : 'degraded',
      service: 'echo-ramp',
      env: config.NODE_ENV,
      checks,
    });
  });

  await app.register(serverSessionRoutes, { prefix: '/v1/server/sessions' });
  await app.register(serverAccountRoutes, { prefix: '/v1/server/accounts' });
  await app.register(serverUserRoutes, { prefix: '/v1/server/users' });
  await app.register(serverWebhookRoutes, { prefix: '/v1/server/webhooks' });

  await app.register(privyAuthRoutes, { prefix: '/v1/auth' });

  await app.register(clientSessionRoutes, { prefix: '/v1/client/session' });
  await app.register(clientAccountRoutes, { prefix: '/v1/client/accounts' });
  await app.register(clientBusinessApplicationRoutes, { prefix: '/v1/client/business-applications' });
  await app.register(clientKycRoutes, { prefix: '/v1/client/kyc' });
  await app.register(clientWalletRoutes, { prefix: '/v1/client/wallets' });
  await app.register(clientBankRoutes, { prefix: '/v1/client/bank' });
  await app.register(clientQuoteRoutes, { prefix: '/v1/client/quotes' });
  await app.register(clientOrderRoutes, { prefix: '/v1/client/orders' });
  await app.register(clientTransferRoutes, { prefix: '/v1/client/transfers' });
  await app.register(clientActivityRoutes, { prefix: '/v1/client/activity' });
  await app.register(clientBusinessPaymentRoutes, { prefix: '/v1/client/accounts' });
  await app.register(clientRailRoutes, { prefix: '/v1/client/accounts' });
  await app.register(clientSafeRoutes, { prefix: '/v1/client' });
  await app.register(clientWorkspaceRoutes, { prefix: '/v1/client' });

  await app.register(adminRoutes, { prefix: '/v1/admin' });

  await app.register(sumsubWebhookRoutes, { prefix: '/v1/webhooks/sumsub' });
  await app.register(privyWebhookRoutes, { prefix: '/v1/webhooks/privy' });
  await app.register(honeycoinWebhookRoutes, { prefix: '/v1/webhooks/honeycoin' });
  await app.register(aveniaWebhookRoutes, { prefix: '/v1/webhooks/avenia' });
  await app.register(onmetaWebhookRoutes, { prefix: '/v1/webhooks/onmeta' });
  await app.register(lydiamWebhookRoutes, { prefix: '/v1/webhooks/lydiam' });
  await app.register(bcbWebhookRoutes, { prefix: '/v1/webhooks/bcb' });
  await app.register(bankAggregatorWebhookRoutes, { prefix: '/v1/webhooks/bank-aggregator' });

  if (config.NODE_ENV !== 'production' && isStubMode()) {
    await app.register(devDemoRoutes, { prefix: '/v1/dev' });
    if (config.DOCUMENT_STORAGE_PROVIDER === 'local') {
      await app.register(devDocumentStorageRoutes, { prefix: '/v1/dev/document-storage' });
    }
  }

  return app;
}
