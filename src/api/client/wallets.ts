import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody } from '../../lib/validate.js';
import { registerWalletSchema } from '../../schemas/wallets.schema.js';
import { walletService } from '../../services/wallet.service.js';

function toWalletResponse(wallet: {
  id: string;
  address: string;
  chain: string;
  asset: string;
}) {
  return {
    id: wallet.id,
    address: wallet.address,
    chain: wallet.chain,
    asset: wallet.asset,
    status: 'approved',
  };
}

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
    });

    return reply.status(201).send(toWalletResponse(wallet));
  });

  app.get('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const wallets = await walletService.listWallets(request.session.accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletResponse),
    });
  });
};
