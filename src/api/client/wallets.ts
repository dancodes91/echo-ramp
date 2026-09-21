import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { requireClientActor } from '../../lib/client-actor.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { parseBody } from '../../lib/validate.js';
import { registerWalletSchema } from '../../schemas/wallets.schema.js';
import { walletService } from '../../services/wallet.service.js';

export const clientWalletRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    const actor = requireClientActor(request);
    const body = parseBody(registerWalletSchema, request.body ?? {});

    const wallet = actor.sessionId
      ? await walletService.registerWallet({
          userId: actor.userId,
          sessionId: actor.sessionId,
          address: body.address,
          chain: body.chain ?? 'XRPL',
          asset: body.asset,
          provider: body.provider,
          externalWalletId: body.external_wallet_id,
        })
      : await walletService.registerWalletForAccount({
          userId: actor.userId,
          accountId: actor.accountId,
          address: body.address,
          chain: body.chain ?? 'XRPL',
          asset: body.asset,
          provider: body.provider,
          externalWalletId: body.external_wallet_id,
        });

    return reply.status(201).send(toWalletClientPayload(wallet));
  });

  app.get('/', async (request, reply) => {
    const actor = requireClientActor(request);
    const wallets = await walletService.listWallets(actor.accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletClientPayload),
    });
  });
};
