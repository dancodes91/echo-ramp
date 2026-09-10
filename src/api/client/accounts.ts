import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import { verificationActionSchema } from '../../schemas/verification.schema.js';
import {
  recordEvmTransferSchema,
  recordWalletFundingSchema,
  registerWalletSchema,
  synchronizePrivyWalletSchema,
} from '../../schemas/wallets.schema.js';
import { AccountAccessRole } from '../../types/index.js';
import { accountService } from '../../services/account.service.js';
import { walletService } from '../../services/wallet.service.js';
import { bankLinksRepo } from '../../db/repositories/bank-links.repo.js';
import { BankLinkStatus } from '../../types/index.js';
import { balanceService } from '../../services/balance.service.js';
import { verificationService } from '../../services/verification.service.js';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

function toVerificationPayload(result: Awaited<ReturnType<typeof verificationService.getVerification>>) {
  return {
    subject_type: result.subjectType,
    status: result.status,
    provider_status: result.providerStatus,
    hosted_url: result.hostedUrl,
    tos_accepted: result.tosAccepted,
    tos_url: result.tosUrl,
    capabilities: [...result.capabilities],
    outstanding_requirements: [...result.outstandingRequirements],
    rejection_reason: result.rejectionReason,
    retryable: result.retryable,
  };
}

export const clientAccountRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.get('/', async (request, reply) => {
    const actor = principal(request);
    const accounts = await accountService.listAccessible(actor.userId);
    return reply.status(200).send({
      accounts: accounts.map((account) => ({
        account_id: account.id,
        type: account.type,
        display_name: account.displayName,
        role: account.role,
        status: account.status,
        active: account.id === actor.accountId,
      })),
    });
  });

  app.get('/:accountId/wallets', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    await accountService.requireAccess(actor.userId, accountId, AccountAccessRole.Viewer);
    const wallets = await walletService.listWallets(accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletClientPayload),
    });
  });

  app.post('/:accountId/wallets', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(registerWalletSchema, request.body ?? {});
    const wallet = await walletService.registerWalletForAccount({
      userId: actor.userId,
      accountId,
      address: body.address,
      chain: body.chain ?? 'XRPL',
      asset: body.asset,
      provider: body.provider,
      externalWalletId: body.external_wallet_id,
    });

    return reply.status(201).send(toWalletClientPayload(wallet));
  });

  app.post('/:accountId/wallets/privy', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(synchronizePrivyWalletSchema, request.body ?? {});
    const wallet = await walletService.synchronizePrivyWallet({
      userId: actor.userId,
      accountId,
      chain: body.chain,
    });
    return reply.status(200).send(toWalletClientPayload(wallet));
  });

  app.post('/:accountId/verification/tos', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(verificationActionSchema, request.body ?? {});
    const result = await verificationService.initiateTerms({
      userId: actor.userId,
      accountId,
      email: body.email,
      businessName: body.business_name,
      ipAddress: request.ip,
    });
    return reply.status(200).send(toVerificationPayload(result));
  });

  app.post('/:accountId/verification', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(verificationActionSchema, request.body ?? {});
    const result = await verificationService.startVerification({
      userId: actor.userId,
      accountId,
      email: body.email,
      businessName: body.business_name,
      redirectUrl: body.redirect_uri,
      endorsements: body.endorsements,
    });
    return reply.status(200).send(toVerificationPayload(result));
  });

  app.get('/:accountId/verification', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const result = await verificationService.getVerification({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send(toVerificationPayload(result));
  });

  app.get('/:accountId/balances', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const balances = await balanceService.getAccountBalances({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({
      balances: balances.map((balance) => ({
        wallet_id: balance.walletId,
        wallet_address: balance.walletAddress,
        chain: balance.chain,
        token: balance.tokenAddress,
        asset: balance.amount.asset,
        amount: balance.amount.base.toString(),
        decimals: balance.amount.decimals,
        observed_at: balance.observedAt.toISOString(),
      })),
    });
  });

  app.post('/:accountId/wallets/evm-transfers', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(recordEvmTransferSchema, request.body ?? {});
    await walletService.recordEvmTransfer({
      userId: actor.userId,
      accountId,
      walletId: body.wallet_id,
      txHash: body.tx_hash,
      toAddress: body.to_address,
      amount: body.amount,
      chain: body.chain,
      asset: body.asset,
    });

    return reply.status(204).send();
  });

  app.post('/:accountId/wallets/funding', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(recordWalletFundingSchema, request.body ?? {});
    await walletService.recordWalletFunding({
      userId: actor.userId,
      accountId,
      walletId: body.wallet_id,
      direction: body.direction,
      method: body.method,
      chain: body.chain,
      amount: body.amount,
      asset: body.asset,
      status: body.status,
      providerStatus: body.provider_status,
    });

    return reply.status(204).send();
  });

  app.get('/:accountId/bank-links', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    await accountService.requireAccess(actor.userId, accountId, AccountAccessRole.Viewer);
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
