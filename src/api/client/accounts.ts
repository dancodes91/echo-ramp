import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseParams } from '../../lib/validate.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import { AccountAccessRole } from '../../types/index.js';
import { accountService } from '../../services/account.service.js';
import { walletsRepo } from '../../db/repositories/wallets.repo.js';
import { bankLinksRepo } from '../../db/repositories/bank-links.repo.js';
import { BankLinkStatus } from '../../types/index.js';

export const clientAccountRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const accounts = await accountService.listAccessible(request.session.userId);
    return reply.status(200).send({
      accounts: accounts.map((account) => ({
        account_id: account.id,
        type: account.type,
        display_name: account.displayName,
        role: account.role,
        status: account.status,
        active: account.id === request.session?.accountId,
      })),
    });
  });

  app.get('/:accountId/wallets', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    await accountService.requireAccess(request.session.userId, accountId, AccountAccessRole.Viewer);
    const wallets = await walletsRepo.findByAccountId(accountId);
    return reply.status(200).send({
      wallets: wallets.map((wallet) => ({
        id: wallet.id,
        address: wallet.address,
        chain: wallet.chain,
        asset: wallet.asset,
        status: 'approved',
      })),
    });
  });

  app.get('/:accountId/bank-links', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    await accountService.requireAccess(request.session.userId, accountId, AccountAccessRole.Viewer);
    const links = await bankLinksRepo.findByAccountId(accountId, BankLinkStatus.Linked);
    return reply.status(200).send({
      bank_links: links.map((link) => ({
        id: link.id,
        provider: link.provider,
        masked_account_number: link.maskedAccountNumber,
        institution_name: link.institutionName,
        status: link.status,
      })),
    });
  });
};
