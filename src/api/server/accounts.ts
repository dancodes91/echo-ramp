import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  accountIdParamsSchema,
  createAccountSchema,
  grantAccessSchema,
  revokeAccessParamsSchema,
} from '../../schemas/accounts.schema.js';
import { accountService } from '../../services/account.service.js';

function getIntegratorId(request: FastifyRequest): string {
  if (!request.integrator?.integratorId) {
    throw new UnauthorizedError();
  }
  return request.integrator.integratorId;
}

function toAccountResponse(account: {
  id: string;
  type: string;
  displayName: string;
  ownerUserId: string;
  status: string;
}) {
  return {
    account_id: account.id,
    type: account.type,
    display_name: account.displayName,
    owner_user_id: account.ownerUserId,
    status: account.status,
  };
}

export const serverAccountRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const body = parseBody(createAccountSchema, request.body);

    const account = await accountService.createAccount({
      integratorId,
      ownerUserId: body.owner_user_id,
      type: body.type,
      displayName: body.display_name,
    });

    return reply.status(201).send(toAccountResponse(account));
  });

  app.post('/:accountId/access', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(grantAccessSchema, request.body);

    const access = await accountService.grantAccess({
      integratorId,
      accountId,
      userId: body.user_id,
      role: body.role,
    });

    return reply.status(201).send({
      account_id: access.accountId,
      user_id: access.userId,
      role: access.role,
      status: access.status,
    });
  });

  app.delete('/:accountId/access/:userId', async (request, reply) => {
    const integratorId = getIntegratorId(request);
    const { accountId, userId } = parseParams(revokeAccessParamsSchema, request.params);

    await accountService.revokeAccess({ integratorId, accountId, userId });
    return reply.status(204).send();
  });
};
