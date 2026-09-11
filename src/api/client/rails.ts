import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams, parseQuery } from '../../lib/validate.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import {
  aveniaKycImportSchema,
  aveniaKycStartSchema,
  aveniaOrderSchema,
  aveniaPixInfoQuerySchema,
  aveniaQuoteSchema,
  onmetaBankLinkSchema,
  onmetaKycStartSchema,
  onmetaOrderSchema,
  onmetaQuoteSchema,
  onmetaTxHashSchema,
  onmetaUpiLinkSchema,
  onmetaUtrSchema,
  honeycoinBanksQuerySchema,
  honeycoinMomoQuerySchema,
  honeycoinRateQuerySchema,
  honeycoinResolveSchema,
  honeycoinUptimeQuerySchema,
  offrampOrderSchema,
  offrampQuoteSchema,
  connectionOpenSchema,
  onrampOrderSchema,
  onrampQuoteSchema,
  railOrderCreateSchema,
  railOrderParamsSchema,
  railPickerQuerySchema,
  railQuoteSchema,
} from '../../schemas/rail.schema.js';
import { MovementDirection, ProviderCapability } from '../../types/index.js';
import { aveniaKycService, type AveniaKycView } from '../../services/avenia-kyc.service.js';
import { connectionService } from '../../services/connection.service.js';
import { onmetaKycService, type OnmetaKycView } from '../../services/onmeta-kyc.service.js';
import { railPickerService } from '../../services/rail-picker.service.js';
import { railService } from '../../services/rail.service.js';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

export const clientRailRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/:accountId/connections', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const connections = await connectionService.list(actor.userId, accountId);
    return reply.status(200).send({ connections });
  });

  app.post('/:accountId/connections', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(connectionOpenSchema, request.body ?? {});
    const connection = await connectionService.open({
      userId: actor.userId,
      accountId,
      provider: body.provider,
      capability: body.capability as ProviderCapability,
      email: body.email,
      redirectUrl: body.redirect_url,
    });
    return reply.status(201).send(connection);
  });

  app.get('/:accountId/rails', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(railPickerQuerySchema, request.query);
    const rails = await railPickerService.listOptions({
      userId: actor.userId,
      accountId,
      direction:
        query.direction === 'onramp' ? MovementDirection.FiatToCrypto : MovementDirection.CryptoToFiat,
      amount: query.amount,
      fiatCurrency: query.fiat_currency,
      asset: query.asset,
    });
    return reply.status(200).send({ rails, auto_routed: false });
  });

  app.post('/:accountId/rails/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(railQuoteSchema, request.body ?? {});
    const fiatCurrency =
      body.fiat_currency ??
      (body.provider === 'avenia' ? 'BRL' : body.provider === 'onmeta' ? 'INR' : undefined);
    if (!fiatCurrency) {
      return reply.status(422).send({
        error: { code: 'fiat_currency_required', message: 'Honeycoin quotes require fiat_currency' },
      });
    }
    const quote = await railService.quote({
      userId: actor.userId,
      accountId,
      provider: body.provider,
      direction:
        body.direction === 'onramp' ? MovementDirection.FiatToCrypto : MovementDirection.CryptoToFiat,
      fiatCurrency,
      amount: body.amount,
      method: body.method,
      countryCode: body.country_code,
      asset: body.asset,
    });
    return reply.status(200).send(quote);
  });

  app.post('/:accountId/rails/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(railOrderCreateSchema, request.body ?? {});
    const order = await railService.createOrder({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
      quoteId: body.quote_id,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(order);
  });

  app.get('/:accountId/rails/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const orders = await railService.listOrders({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({ orders });
  });

  app.get('/:accountId/rails/orders/:orderId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const order = await railService.getOrder({ userId: actor.userId, accountId, orderId });
    return reply.status(200).send(order);
  });

  app.post('/:accountId/onramp/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onrampQuoteSchema, request.body ?? {});
    const quote = await railService.quote({
      userId: actor.userId,
      accountId,
      provider: body.provider ?? 'honeycoin',
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: body.fiat_currency,
      amount: body.amount,
      method: body.method,
      countryCode: body.country_code,
      asset: body.asset,
    });
    return reply.status(200).send(quote);
  });

  app.post('/:accountId/onramp/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onrampOrderSchema, request.body ?? {});
    const order = await railService.createOrder({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
      quoteId: body.quote_id,
      idempotencyKey: body.idempotency_key,
      chargeDetails: body.charge_details
        ? {
            phoneNumber: body.charge_details.phone_number,
            momoOperatorId: body.charge_details.momo_operator_id,
            email: body.charge_details.email,
            successRedirectUrl: body.charge_details.success_redirect_url,
            failureRedirectUrl: body.charge_details.failure_redirect_url,
          }
        : undefined,
    });
    return reply.status(201).send(order);
  });

  app.get('/:accountId/onramp/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const orders = await railService.listOrders({
      userId: actor.userId,
      accountId,
      direction: MovementDirection.FiatToCrypto,
    });
    return reply.status(200).send({ orders });
  });

  app.get('/:accountId/onramp/orders/:orderId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const order = await railService.getOrder({ userId: actor.userId, accountId, orderId });
    return reply.status(200).send(order);
  });

  app.post('/:accountId/offramp/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(offrampQuoteSchema, request.body ?? {});
    const quote = await railService.quote({
      userId: actor.userId,
      accountId,
      provider: body.provider ?? 'honeycoin',
      direction: MovementDirection.CryptoToFiat,
      fiatCurrency: body.fiat_currency,
      amount: body.amount,
      method: body.method,
      countryCode: body.country_code,
      asset: body.asset,
    });
    return reply.status(200).send(quote);
  });

  app.post('/:accountId/offramp/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(offrampOrderSchema, request.body ?? {});
    const order = await railService.createOrder({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
      quoteId: body.quote_id,
      idempotencyKey: body.idempotency_key,
      payoutMethod: {
        accountName: body.payout_method.account_name,
        accountNumber: body.payout_method.account_number,
        code: body.payout_method.code,
        businessNumber: body.payout_method.business_number,
      },
    });
    return reply.status(201).send(order);
  });

  app.get('/:accountId/offramp/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const orders = await railService.listOrders({
      userId: actor.userId,
      accountId,
      direction: MovementDirection.CryptoToFiat,
    });
    return reply.status(200).send({ orders });
  });

  app.get('/:accountId/offramp/orders/:orderId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const order = await railService.getOrder({ userId: actor.userId, accountId, orderId });
    return reply.status(200).send(order);
  });

  app.get('/:accountId/corridors/honeycoin/banks', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(honeycoinBanksQuerySchema, request.query);
    const banks = await railService.listBanks(actor.userId, accountId, query.country ?? 'KE');
    return reply.status(200).send({ banks });
  });

  app.get('/:accountId/corridors/honeycoin/momo-operators', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(honeycoinMomoQuerySchema, request.query);
    const operators = await railService.listMomoOperators(actor.userId, accountId, query.currency);
    return reply.status(200).send({ operators });
  });

  app.get('/:accountId/corridors/honeycoin/uptime', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(honeycoinUptimeQuerySchema, request.query);
    const currencies = await railService.listUptime(actor.userId, accountId, query.currency);
    return reply.status(200).send({ currencies });
  });

  app.post('/:accountId/corridors/honeycoin/resolve', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(honeycoinResolveSchema, request.body ?? {});
    const resolved = await railService.resolveAccount(actor.userId, accountId, {
      accountNumber: body.account_number,
      currency: body.currency,
      method: body.method,
      bankCode: body.bank_code,
      momoOperator: body.momo_operator,
    });
    return reply.status(200).send({
      account_id: resolved.accountId,
      account_name: resolved.accountName,
    });
  });

  app.post('/:accountId/corridors/avenia/kyc', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(aveniaKycStartSchema, request.body ?? {});
    const verification = await aveniaKycService.startVerification({
      userId: actor.userId,
      accountId,
      redirectUrl: body.redirect_url,
    });
    return reply.status(201).send(serializeAveniaKyc(verification));
  });

  app.get('/:accountId/corridors/avenia/kyc', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const verification = await aveniaKycService.getVerification({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send(serializeAveniaKyc(verification));
  });

  app.post('/:accountId/corridors/avenia/kyc/import', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(aveniaKycImportSchema, request.body ?? {});
    const verification = await aveniaKycService.importSumsubToken({
      userId: actor.userId,
      accountId,
      importToken: body.import_token,
    });
    return reply.status(200).send(serializeAveniaKyc(verification));
  });

  app.post('/:accountId/corridors/avenia/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(aveniaQuoteSchema, request.body ?? {});
    const quote = await railService.quote({
      userId: actor.userId,
      accountId,
      provider: 'avenia',
      direction:
        body.direction === 'onramp' ? MovementDirection.FiatToCrypto : MovementDirection.CryptoToFiat,
      fiatCurrency: 'BRL',
      amount: body.amount,
      asset: body.asset,
    });
    return reply.status(200).send(quote);
  });

  app.post('/:accountId/corridors/avenia/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(aveniaOrderSchema, request.body ?? {});
    const pixDestination = body.pix_destination
      ? {
          pixKey: body.pix_destination.pix_key,
          pixMessage: body.pix_destination.pix_message,
          userName: body.pix_destination.user_name,
          bankCode: body.pix_destination.bank_code,
          branchCode: body.pix_destination.branch_code,
          accountNumber: body.pix_destination.account_number,
          accountType: body.pix_destination.account_type,
          taxId: body.pix_destination.tax_id,
        }
      : body.pix_key
        ? { pixKey: body.pix_key, pixMessage: body.pix_message }
        : undefined;
    const order = await railService.createOrder({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
      quoteId: body.quote_id,
      idempotencyKey: body.idempotency_key,
      pixDestination,
      pixMessage: body.pix_message,
      permit: body.permit,
    });
    return reply.status(201).send(order);
  });

  app.get('/:accountId/corridors/avenia/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const orders = await railService.listOrders({
      userId: actor.userId,
      accountId,
      provider: 'avenia',
    });
    return reply.status(200).send({ orders });
  });

  app.get('/:accountId/corridors/avenia/orders/:orderId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const order = await railService.getOrder({ userId: actor.userId, accountId, orderId });
    if (order.provider !== 'avenia') {
      return reply.status(404).send({ error: { code: 'order_not_found', message: 'Rail order was not found' } });
    }
    return reply.status(200).send(order);
  });

  app.get('/:accountId/corridors/avenia/pix-info', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(aveniaPixInfoQuerySchema, request.query);
    const info = await railService.lookupPix(
      actor.userId,
      accountId,
      query.pix_key,
      query.decode !== 'false',
    );
    return reply.status(200).send({
      name: info.name,
      tax_id: info.taxId,
      bank_name: info.bankName,
      ispb: info.ispb,
      amount: info.amount,
    });
  });

  app.get('/:accountId/corridors/avenia/blocked-ispbs', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const ispbs = await railService.listBlockedIspbs(actor.userId, accountId);
    return reply.status(200).send({
      ispbs: ispbs.map((row) => ({
        ispb: row.ispb,
        bank_name: row.bankName,
        blocked_operations: row.blockedOperations,
      })),
    });
  });

  app.post('/:accountId/corridors/onmeta/kyc', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onmetaKycStartSchema, request.body ?? {});
    const verification = await onmetaKycService.startVerification({
      userId: actor.userId,
      accountId,
      email: body.email,
      redirectUrl: body.redirect_url,
    });
    return reply.status(201).send(serializeOnmetaKyc(verification));
  });

  app.get('/:accountId/corridors/onmeta/kyc', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const verification = await onmetaKycService.getVerification({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send(serializeOnmetaKyc(verification));
  });

  app.post('/:accountId/corridors/onmeta/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onmetaQuoteSchema, request.body ?? {});
    const quote = await railService.quote({
      userId: actor.userId,
      accountId,
      provider: 'onmeta',
      direction:
        body.direction === 'onramp' ? MovementDirection.FiatToCrypto : MovementDirection.CryptoToFiat,
      fiatCurrency: 'INR',
      amount: body.amount,
      method: body.method,
      asset: body.asset,
    });
    return reply.status(200).send(quote);
  });

  app.post('/:accountId/corridors/onmeta/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onmetaOrderSchema, request.body ?? {});
    const order = await railService.createOrder({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
      quoteId: body.quote_id,
      idempotencyKey: body.idempotency_key,
      paymentMode: body.payment_mode,
      bankDetails: body.bank_details
        ? {
            accountNumber: body.bank_details.account_number,
            ifsc: body.bank_details.ifsc,
            accountName: body.bank_details.account_name,
          }
        : undefined,
      upi: body.upi
        ? {
            upiId: body.upi.upi_id,
            name: body.upi.name,
          }
        : undefined,
    });
    return reply.status(201).send(order);
  });

  app.get('/:accountId/corridors/onmeta/orders', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const orders = await railService.listOrders({
      userId: actor.userId,
      accountId,
      provider: 'onmeta',
    });
    return reply.status(200).send({ orders });
  });

  app.get('/:accountId/corridors/onmeta/orders/:orderId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const order = await railService.getOrder({ userId: actor.userId, accountId, orderId });
    if (order.provider !== 'onmeta') {
      return reply.status(404).send({ error: { code: 'order_not_found', message: 'Rail order was not found' } });
    }
    return reply.status(200).send(order);
  });

  app.post('/:accountId/corridors/onmeta/orders/:orderId/utr', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const body = parseBody(onmetaUtrSchema, request.body ?? {});
    const order = await railService.attachPayment({
      userId: actor.userId,
      accountId,
      orderId,
      utr: body.utr,
    });
    return reply.status(200).send(order);
  });

  app.post('/:accountId/corridors/onmeta/orders/:orderId/tx-hash', async (request, reply) => {
    const actor = principal(request);
    const { accountId, orderId } = parseParams(railOrderParamsSchema, request.params);
    const body = parseBody(onmetaTxHashSchema, request.body ?? {});
    const order = await railService.attachPayment({
      userId: actor.userId,
      accountId,
      orderId,
      txHash: body.tx_hash,
    });
    return reply.status(200).send(order);
  });

  app.get('/:accountId/corridors/onmeta/banks', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const banks = await railService.listOnmetaBanks(actor.userId, accountId);
    return reply.status(200).send({
      banks: banks.map((row) => ({
        account_number: row.accountNumber,
        ifsc: row.ifsc,
        reference_number: row.referenceNumber,
        status: row.status,
        holder_name: row.holderName,
      })),
    });
  });

  app.post('/:accountId/corridors/onmeta/banks', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onmetaBankLinkSchema, request.body ?? {});
    const bank = await railService.linkOnmetaBank(actor.userId, accountId, {
      accountNumber: body.account_number,
      ifsc: body.ifsc,
      accountName: body.account_name,
    });
    return reply.status(201).send({
      account_number: bank.accountNumber,
      ifsc: bank.ifsc,
      reference_number: bank.referenceNumber,
      status: bank.status,
      holder_name: bank.holderName,
    });
  });

  app.get('/:accountId/corridors/onmeta/upi', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const upis = await railService.listOnmetaUpis(actor.userId, accountId);
    return reply.status(200).send({
      upis: upis.map((row) => ({
        upi_id: row.upiId,
        reference_id: row.referenceId,
        name: row.name,
        status: row.status,
      })),
    });
  });

  app.post('/:accountId/corridors/onmeta/upi', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(onmetaUpiLinkSchema, request.body ?? {});
    const upi = await railService.linkOnmetaUpi(actor.userId, accountId, {
      upiId: body.upi_id,
      name: body.name,
    });
    return reply.status(201).send({
      upi_id: upi.upiId,
      reference_id: upi.referenceId,
      name: upi.name,
      status: upi.status,
    });
  });

  app.get('/:accountId/corridors/onmeta/limits', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const limits = await railService.onmetaLimits(actor.userId, accountId);
    return reply.status(200).send({
      user_limit: limits.userLimit,
      remaining_amount: limits.remainingAmount,
      note: 'Basic KYC is typically ₹100,000 per transaction and ₹20,000 per day. Confirm remaining with OnMeta before a ticket.',
    });
  });

  app.get('/:accountId/corridors/onmeta/currencies', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const currencies = await railService.onmetaCurrencies(actor.userId, accountId);
    return reply.status(200).send({
      currencies: currencies.map((row) => ({
        currency: row.currency,
        payment_modes: row.paymentModes,
      })),
    });
  });

  app.get('/:accountId/corridors/honeycoin/rate', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const query = parseQuery(honeycoinRateQuerySchema, request.query);
    const rate = await railService.liveRate(
      actor.userId,
      accountId,
      query.from,
      query.to,
      query.amount ?? '1',
    );
    return reply.status(200).send(rate);
  });
};

function serializeOnmetaKyc(view: OnmetaKycView) {
  return {
    subject_type: view.subjectType,
    status: view.status,
    provider_status: view.providerStatus,
    hosted_url: view.hostedUrl,
    email: view.email,
    capabilities: view.capabilities,
    outstanding_requirements: view.outstandingRequirements,
    rejection_reason: view.rejectionReason,
    retryable: view.retryable,
  };
}

function serializeAveniaKyc(view: AveniaKycView) {
  return {
    subject_type: view.subjectType,
    status: view.status,
    provider_status: view.providerStatus,
    hosted_url: view.hostedUrl,
    sub_account_id: view.subAccountId,
    capabilities: view.capabilities,
    outstanding_requirements: view.outstandingRequirements,
    rejection_reason: view.rejectionReason,
    retryable: view.retryable,
  };
}
