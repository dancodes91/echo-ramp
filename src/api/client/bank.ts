import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  completeBankLinkParamsSchema,
  completeBankLinkSchema,
  initiateBankLinkSchema,
} from '../../schemas/bank.schema.js';
import { BankLinkProvider } from '../../types/index.js';
import { bankLinkService } from '../../services/bank-link.service.js';

function toBankAccountResponse(link: {
  id: string;
  provider: string;
  maskedAccountNumber: string | null;
  institutionName: string | null;
  status: string;
}) {
  return {
    id: link.id,
    provider: link.provider,
    masked_account_number: link.maskedAccountNumber,
    institution_name: link.institutionName,
    status: link.status,
  };
}

export const clientBankRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/links', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(initiateBankLinkSchema, request.body ?? {});

    const result = await bankLinkService.initiateLink({
      userId: request.session.userId,
      sessionId: request.session.sessionId,
      provider: body.provider ?? BankLinkProvider.PlaidUs,
    });

    return reply.status(200).send({
      link_id: result.linkId,
      link_token: result.linkToken,
      provider: result.provider,
    });
  });

  app.post('/links/:linkId/complete', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { linkId } = parseParams(completeBankLinkParamsSchema, request.params);
    const body = parseBody(completeBankLinkSchema, request.body ?? {});

    const link = await bankLinkService.completeLink({
      userId: request.session.userId,
      linkId,
      publicToken: body.public_token,
      accountId: body.account_id,
    });

    return reply.status(200).send(toBankAccountResponse(link));
  });

  app.get('/accounts', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const links = await bankLinkService.listLinkedAccounts(request.session.accountId);
    return reply.status(200).send({
      accounts: links.map(toBankAccountResponse),
    });
  });

  app.get('/links', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const links = await bankLinkService.listLinkedAccounts(request.session.accountId);
    return reply.status(200).send({
      links: links.map(toBankAccountResponse),
    });
  });
};
