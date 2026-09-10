import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { NotFoundError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import {
  bankPayoutSchema,
  confirmSendSchema,
  orderIdParamsSchema,
  submitOrderSchema,
} from '../../schemas/orders.schema.js';
import { orderService } from '../../services/order.service.js';

export const clientOrderRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.post('/', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const body = parseBody(submitOrderSchema, request.body);

    const order = await orderService.submitOrder({
      sessionId: request.session.sessionId,
      quoteId: body.quote_id,
      integratorId: request.session.integratorId,
    });

    return reply.status(201).send({
      order_id: order.id,
      provider_order_id: order.providerOrderId,
      status: order.status,
      compliance_status: order.complianceStatus,
      programme_deposit_address: order.programmeDepositAddress,
    });
  });

  app.get('/:orderId', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { orderId } = parseParams(orderIdParamsSchema, request.params);
    const order = await orderService.getOrder(orderId);

    if (!order || order.sessionId !== request.session.sessionId) {
      throw new NotFoundError('Order not found');
    }

    return reply.status(200).send({
      order_id: order.id,
      provider_order_id: order.providerOrderId,
      status: order.status,
      compliance_status: order.complianceStatus,
      programme_deposit_address: order.programmeDepositAddress,
      tx_hash: order.txHash,
    });
  });

  app.get('/:orderId/payment-instructions', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { orderId } = parseParams(orderIdParamsSchema, request.params);
    const instructions = await orderService.getPaymentInstructions(
      orderId,
      request.session.userId,
    );

    if (instructions.kind === 'evm_erc20') {
      return reply.status(200).send({
        kind: instructions.kind,
        order_id: instructions.orderId,
        chain_id: instructions.chainId,
        token: instructions.token,
        source_address: instructions.sourceAddress,
        to: instructions.to,
        amount: instructions.amount,
        decimals: instructions.decimals,
        asset: instructions.asset,
        memo: instructions.memo,
      });
    }

    return reply.status(200).send({
      kind: instructions.kind,
      order_id: instructions.orderId,
      network: instructions.network,
      ws_url: instructions.wsUrl,
      source_address: instructions.sourceAddress,
      destination: instructions.destination,
      destination_tag: instructions.destinationTag,
      memo: instructions.memo,
      amount: instructions.amount,
      currency: instructions.currency,
      issuer: instructions.issuer,
      asset: instructions.asset,
      faucet_enabled: instructions.faucetEnabled,
    });
  });

  app.post('/:orderId/confirm-send', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { orderId } = parseParams(orderIdParamsSchema, request.params);
    const body = parseBody(confirmSendSchema, request.body);

    const order = await orderService.confirmStablecoinSend(
      orderId,
      body.tx_hash,
      request.session.userId,
    );

    return reply.status(200).send({
      order_id: order.id,
      status: order.status,
      compliance_status: order.complianceStatus,
      tx_hash: order.txHash,
    });
  });

  app.post('/:orderId/bank-payout', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { orderId } = parseParams(orderIdParamsSchema, request.params);
    const body = parseBody(bankPayoutSchema, request.body ?? {});

    const session = await orderService.initiateBankPayout(
      orderId,
      body.bank_link_id,
      request.session.userId,
    );
    return reply.status(200).send({
      payment_authorisation_id: session.paymentAuthorisationId,
      provider: session.provider,
      link_token: session.linkToken,
      session_url: session.sessionUrl,
      amount: session.amount,
      currency: session.currency,
      status: session.status,
    });
  });
};
