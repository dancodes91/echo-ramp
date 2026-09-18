import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { parseBody } from '../../lib/validate.js';
import { registerWalletSchema } from '../../schemas/wallets.schema.js';
import { walletService } from '../../services/wallet.service.js';

export const clientWalletRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(registerWalletSchema, request.body ?? {});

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
  });

  app.get('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const wallets = await walletService.listWallets(request.session.accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletClientPayload),
    });
  });
};
