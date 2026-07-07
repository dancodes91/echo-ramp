import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { toTransferResponse } from '../../lib/transfer-response.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  confirmTransferSchema,
  initiateTransferSchema,
  transferIdParamsSchema,
} from '../../schemas/transfers.schema.js';
import { TransferError, transferService } from '../../services/transfer.service.js';

export const clientTransferRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(initiateTransferSchema, request.body ?? {});

    try {
      const transfer = await transferService.initiateTransfer({
        sessionId: request.session.sessionId,
        userId: request.session.userId,
        integratorId: request.session.integratorId,
        sourceWalletId: body.source_wallet_id,
        destinationWalletId: body.destination_wallet_id,
        amount: body.amount,
      });

      return reply.status(201).send(toTransferResponse(transfer));
    } catch (err) {
      if (err instanceof TransferError) {
        throw err;
      }
      throw err;
    }
  });

  app.get('/:transferId', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { transferId } = parseParams(transferIdParamsSchema, request.params);
    const transfer = await transferService.getTransfer(transferId, request.session.sessionId);

    if (!transfer) {
      throw new NotFoundError('Transfer not found');
    }

    return reply.status(200).send(toTransferResponse(transfer));
  });

  app.post('/:transferId/confirm', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { transferId } = parseParams(transferIdParamsSchema, request.params);
    const body = parseBody(confirmTransferSchema, request.body ?? {});

    try {
      const transfer = await transferService.confirmTransfer(
        transferId,
        request.session.sessionId,
        request.session.userId,
        body.tx_hash,
      );

      return reply.status(200).send(toTransferResponse(transfer));
    } catch (err) {
      if (err instanceof TransferError) {
        throw err;
      }
      throw err;
    }
  });
};
