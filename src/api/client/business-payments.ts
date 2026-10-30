import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { centsToUsd } from '../../adapters/n3xt/n3xt-map.js';
import type { BusinessPaymentRow, EscrowAgreementRow } from '../../db/repositories/business-payments.repo.js';
import { AppError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import {
  businessListQuerySchema,
  businessPaymentCreateSchema,
  escrowAcceptSchema,
  escrowCreateSchema,
  escrowParamsSchema,
} from '../../schemas/business-payments.schema.js';
import { businessPaymentsService } from '../../services/business-payments.service.js';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

function clientIp(request: FastifyRequest): string | null {
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() ?? null;
  }
  return request.ip ?? null;
}

function idempotencyKey(request: FastifyRequest): string {
  const header = request.headers['idempotency-key'];
  const key = Array.isArray(header) ? header[0] : header;
  if (!key) {
    throw new AppError('missing_idempotency_key', 'Idempotency-Key header is required', 400);
  }
  if (key.length > 255) {
    throw new AppError('invalid_idempotency_key', 'Idempotency-Key is too long', 400);
  }
  return key;
}

function paymentView(row: BusinessPaymentRow) {
  return {
    id: row.id,
    kind: row.kind,
    direction: row.direction,
    counterparty_name: row.counterpartyName,
    sender_wallet_ref: row.senderWalletRef,
    amount: centsToUsd(row.amountBase),
    amount_cents: row.amountBase,
    currency: row.currency,
    status: row.status,
    provider_status: row.providerStatus,
    description: row.description,
    provider_payment_id: row.providerPaymentId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function escrowView(row: EscrowAgreementRow) {
  const fee = row.metadata.feeCents;
  return {
    id: row.id,
    role: row.role,
    counterparty_name: row.counterpartyName,
    trade_ref: row.tradeRef,
    milestone_ref: row.milestoneRef,
    amount: centsToUsd(row.amountBase),
    amount_cents: row.amountBase,
    fee_cents: typeof fee === 'string' ? fee : null,
    currency: row.currency,
    status: row.status,
    provider_status: row.providerStatus,
    description: row.description,
    initiated_locally: row.metadata.initiatedLocally === true,
    cancellation_requested_by_us: row.metadata.cancellationRequestedBy === 'us',
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function sendStatus(result: { replay: boolean; uncertain: boolean }): number {
  if (result.uncertain) {
    return 202;
  }
  return result.replay ? 200 : 201;
}

export const clientBusinessPaymentRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/:accountId/business-wallets', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const view = await businessPaymentsService.listWallets(actor.userId, accountId);
    return reply.status(200).send({
      linked: view.linked,
      environment: view.environment,
      money_movement_enabled: view.moneyMovementEnabled,
      business_name: view.businessName,
      wallets: view.wallets.map((wallet) => ({
        ref: wallet.ref,
        nickname: wallet.nickname,
        currency: wallet.currency,
        available: centsToUsd(wallet.availableCents),
        available_cents: wallet.availableCents,
        status: wallet.status,
      })),
    });
  });

  app.get('/:accountId/business-payments', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(businessListQuerySchema, request.query);
    const rows = await businessPaymentsService.listPayments(actor.userId, accountId, query.limit ?? 50);
    return reply.status(200).send({ payments: rows.map(paymentView) });
  });

  app.get('/:accountId/counterparties', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const rows = await businessPaymentsService.listCounterparties(actor.userId, accountId);
    return reply.status(200).send({
      counterparties: rows.map((row) => ({
        account_id: row.accountId,
        display_name: row.displayName,
        business_name: row.businessName,
      })),
    });
  });

  app.post('/:accountId/business-payments', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(businessPaymentCreateSchema, request.body ?? {});
    const result = await businessPaymentsService.sendInstantPayment({
      userId: actor.userId,
      accountId,
      idempotencyKey: idempotencyKey(request),
      recipientAccountId: body.recipient_account_id,
      senderWalletRef: body.sender_wallet_ref,
      amount: body.amount,
      description: body.description ?? '',
      ipAddress: clientIp(request),
    });
    return reply.status(sendStatus(result)).send({ payment: paymentView(result.record) });
  });

  app.get('/:accountId/escrows', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const rows = await businessPaymentsService.listEscrows(actor.userId, accountId);
    return reply.status(200).send({ escrows: rows.map(escrowView) });
  });

  app.post('/:accountId/escrows', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(escrowCreateSchema, request.body ?? {});
    const result = await businessPaymentsService.createEscrow({
      userId: actor.userId,
      accountId,
      idempotencyKey: idempotencyKey(request),
      recipientAccountId: body.recipient_account_id,
      initiator: body.initiator,
      walletRef: body.wallet_ref,
      amount: body.amount,
      description: body.description ?? '',
      tradeRef: body.trade_ref ?? null,
      milestoneRef: body.milestone_ref ?? null,
      ipAddress: clientIp(request),
    });
    return reply.status(sendStatus(result)).send({ escrow: escrowView(result.record) });
  });

  for (const action of ['accept', 'decline', 'fulfil', 'cancel'] as const) {
    app.post(`/:accountId/escrows/:escrowId/${action}`, async (request, reply) => {
      const actor = principal(request);
      const params = parseParams(escrowParamsSchema, request.params);
      const body = action === 'accept' ? parseBody(escrowAcceptSchema, request.body ?? {}) : {};
      const escrow = await businessPaymentsService.escrowAction({
        userId: actor.userId,
        accountId: params.accountId,
        escrowId: params.escrowId,
        action,
        walletRef: 'wallet_ref' in body ? body.wallet_ref : undefined,
        ipAddress: clientIp(request),
      });
      return reply.status(200).send({ escrow: escrowView(escrow) });
    });
  }
};
