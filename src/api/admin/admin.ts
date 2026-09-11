import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import {
  adminListQuerySchema,
  adminRailOrderParamsSchema,
  adminRailOrderQuerySchema,
  adminReconcileBodySchema,
} from '../../schemas/admin.schema.js';
import { adminService } from '../../services/admin.service.js';

function clientIp(request: FastifyRequest): string | null {
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() ?? null;
  }
  return request.ip ?? null;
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
    return reply.status(200).send(await adminService.listIntegrators());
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
};
