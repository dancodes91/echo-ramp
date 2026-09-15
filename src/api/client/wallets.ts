import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { parseBody } from '../../lib/validate.js';
import { registerWalletSchema } from '../../schemas/wallets.schema.js';
import { walletService } from '../../services/wallet.service.js';

export const clientWalletRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    const body = parseBody(registerWalletSchema, request.body ?? {});

    if (request.session) {
      const wallet = await walletService.registerWallet({
        userId: request.session.userId,
        sessionId: request.session.sessionId,
        address: body.address,
        chain: body.chain ?? 'XRPL',
        asset: body.asset,
        provider: body.provider,
        externalWalletId: body.external_wallet_id,
      });
      return reply.status(201).send(toWalletClientPayload(wallet));
    }

    if (!request.principal) {
      throw new UnauthorizedError();
    }

    const wallet = await walletService.registerWalletForAccount({
      userId: request.principal.userId,
      accountId: request.principal.accountId,
      address: body.address,
      chain: body.chain ?? 'XRPL',
      asset: body.asset,
      provider: body.provider,
      externalWalletId: body.external_wallet_id,
    });
    return reply.status(201).send(toWalletClientPayload(wallet));
  });

  app.get('/', async (request, reply) => {
    const accountId = request.session?.accountId ?? request.principal?.accountId;
    if (!accountId) {
      throw new UnauthorizedError();
    }

    const wallets = await walletService.listWallets(accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletClientPayload),
    });
  });
};
