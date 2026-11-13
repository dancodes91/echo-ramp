import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import {
  adminAccountActivateSchema,
  adminAccountSuspendSchema,
  adminIntegratorCreateSchema,
  adminIntegratorParamsSchema,
  adminListQuerySchema,
  adminRailOrderParamsSchema,
  adminRailOrderQuerySchema,
  adminReconcileBodySchema,
} from '../../schemas/admin.schema.js';
import { accountLifecycleService, AccountStatusChange } from '../../services/account-lifecycle.service.js';
import { adminService } from '../../services/admin.service.js';
import { integratorAdminService } from '../../services/integrator-admin.service.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import { n3xtLinkSchema } from '../../schemas/business-payments.schema.js';
import { businessPaymentsService } from '../../services/business-payments.service.js';

function clientIp(request: FastifyRequest): string | null {
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() ?? null;
  }
  return request.ip ?? null;
}

function accountStatusChangeBody(result: AccountStatusChange) {
  return {
    account_id: result.account.id,
    status: result.account.status,
    previous_status: result.previousStatus,
    changed: result.changed,
  };
}

export const adminRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/overview', async (_request, reply) => {
    return reply.status(200).send(await adminService.overview());
  });

  app.get('/rail-orders', async (request, reply) => {
    const query = parseQuery(adminRailOrderQuerySchema, request.query);
    return reply.status(200).send(
      await adminService.listRailOrders({
        provider: query.provider,
        status: query.status,
        limit: query.limit ?? 50,
      }),
    );
  });

  app.get('/webhooks', async (request, reply) => {
    const query = parseQuery(adminListQuerySchema, request.query);
    return reply.status(200).send(await adminService.listWebhooks(query.limit ?? 50));
  });

  app.get('/audit', async (request, reply) => {
    const query = parseQuery(adminListQuerySchema, request.query);
    return reply.status(200).send(await adminService.listAudit(query.limit ?? 50));
  });

  app.get('/sessions', async (request, reply) => {
    const query = parseQuery(adminListQuerySchema, request.query);
    return reply.status(200).send(await adminService.listSessions(query.limit ?? 50));
  });

  app.get('/integrators', async (_request, reply) => {
    return reply.status(200).send(await integratorAdminService.list());
  });

  app.post('/integrators', async (request, reply) => {
    const body = parseBody(adminIntegratorCreateSchema, request.body ?? {});
    const created = await integratorAdminService.create({
      name: body.name,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(201).send(created);
  });

  app.post('/integrators/:id/keys/rotate', async (request, reply) => {
    const { id } = parseParams(adminIntegratorParamsSchema, request.params);
    const rotated = await integratorAdminService.rotate({
      id,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(201).send(rotated);
  });

  app.post('/integrators/:id/revoke', async (request, reply) => {
    const { id } = parseParams(adminIntegratorParamsSchema, request.params);
    const revoked = await integratorAdminService.revoke({
      id,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send(revoked);
  });

  app.get('/settings', async (_request, reply) => {
    return reply.status(200).send(await adminService.settings());
  });

  app.post('/reconcile', async (request, reply) => {
    parseBody(adminReconcileBodySchema, request.body ?? {});
    const result = await adminService.reconcile({
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send(result);
  });

  app.post('/rail-orders/:id/refresh', async (request, reply) => {
    const { id } = parseParams(adminRailOrderParamsSchema, request.params);
    const result = await adminService.refreshRailOrder({
      orderId: id,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send(result);
  });

  app.post('/accounts/:accountId/activate', async (request, reply) => {
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(adminAccountActivateSchema, request.body ?? {});
    const result = await accountLifecycleService.activateBusinessAccount({
      accountId,
      reason: body.reason ?? null,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send(accountStatusChangeBody(result));
  });

  app.post('/accounts/:accountId/suspend', async (request, reply) => {
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(adminAccountSuspendSchema, request.body ?? {});
    const result = await accountLifecycleService.suspendBusinessAccount({
      accountId,
      reason: body.reason,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send(accountStatusChangeBody(result));
  });

  app.post('/accounts/:accountId/n3xt-link', async (request, reply) => {
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(n3xtLinkSchema, request.body ?? {});
    const connection = await businessPaymentsService.linkAccount({
      accountId,
      credentialAlias: body.credentialAlias,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send({
      account_id: connection.accountId,
      status: connection.status,
      business_ref: connection.externalRef,
      business_name:
        typeof connection.metadata.businessName === 'string' ? connection.metadata.businessName : null,
      credential_alias:
        typeof connection.metadata.credentialAlias === 'string' ? connection.metadata.credentialAlias : null,
    });
  });

  app.post('/accounts/:accountId/n3xt-unlink', async (request, reply) => {
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const connection = await businessPaymentsService.unlinkAccount({
      accountId,
      actorId: 'admin-api-key',
      ipAddress: clientIp(request),
    });
    return reply.status(200).send({
      account_id: connection.accountId,
      status: connection.status,
      business_ref: connection.externalRef,
    });
  });
};
