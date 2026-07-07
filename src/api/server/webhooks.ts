import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import { integratorWebhookService } from '../../services/integrator-webhook.service.js';

const registerWebhookSchema = z.object({
  url: z.string().url(),
  events: z.array(z.string().min(1)).default([]),
  secret: z.string().min(8).optional(),
});

const updateWebhookSchema = z.object({
  url: z.string().url().optional(),
  events: z.array(z.string().min(1)).optional(),
  enabled: z.boolean().optional(),
  secret: z.string().min(8).optional(),
});

const subscriptionParamsSchema = z.object({
  subscriptionId: z.string().uuid(),
});

const deliveriesQuerySchema = z.object({
  starting_after: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function getIntegratorId(request: FastifyRequest): string {
  if (!request.integrator?.integratorId) {
    throw new UnauthorizedError();
  }
  return request.integrator.integratorId;
}

export const serverWebhookRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/endpoints', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const body = parseBody(registerWebhookSchema, request.body);
    const result = await integratorWebhookService.registerEndpoint({
      integratorId,
      url: body.url,
      events: body.events ?? [],
      secret: body.secret,
    });

    return reply.status(201).send({
      webhook_subscription_id: result.subscriptionId,
      secret: result.secret,
    });
  });

  app.get('/endpoints', async (request) => {
    const integratorId = getIntegratorId(request);
    const endpoints = await integratorWebhookService.listEndpoints(integratorId);
    return { endpoints };
  });

  app.put('/endpoints/:subscriptionId', async (request) => {
    const integratorId = getIntegratorId(request);
    const params = parseParams(subscriptionParamsSchema, request.params);
    const body = parseBody(updateWebhookSchema, request.body);
    const endpoint = await integratorWebhookService.updateEndpoint(
      integratorId,
      params.subscriptionId,
      body,
    );
    return { endpoint };
  });

  app.delete('/endpoints/:subscriptionId', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const params = parseParams(subscriptionParamsSchema, request.params);
    await integratorWebhookService.deleteEndpoint(integratorId, params.subscriptionId);
    return reply.status(204).send();
  });

  app.post('/endpoints/:subscriptionId/test', async (request) => {
    const integratorId = getIntegratorId(request);
    const params = parseParams(subscriptionParamsSchema, request.params);
    return integratorWebhookService.sendTestPing(integratorId, params.subscriptionId);
  });

  app.get('/endpoints/:subscriptionId/deliveries', async (request) => {
    const integratorId = getIntegratorId(request);
    const params = parseParams(subscriptionParamsSchema, request.params);
    const query = parseQuery(deliveriesQuerySchema, request.query);
    const deliveries = await integratorWebhookService.listDeliveries(
      integratorId,
      params.subscriptionId,
      {
        startingAfter: query.starting_after,
        limit: query.limit ?? 20,
      },
    );
    return { deliveries };
  });
};
