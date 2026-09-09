import { FastifyInstance, FastifyPluginAsync } from 'fastify';

import { UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import {
  recordEvmTransferSchema,
  recordWalletFundingSchema,
  registerWalletSchema,
} from '../../schemas/wallets.schema.js';
import { AccountAccessRole } from '../../types/index.js';
import { accountService } from '../../services/account.service.js';
import { walletService } from '../../services/wallet.service.js';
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
    const wallets = await walletService.listWallets(accountId);
    return reply.status(200).send({
      wallets: wallets.map(toWalletClientPayload),
    });
  });

  app.post('/:accountId/wallets', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(registerWalletSchema, request.body ?? {});
    const wallet = await walletService.registerWalletForAccount({
      userId: request.session.userId,
      accountId,
      address: body.address,
      chain: body.chain ?? 'XRPL',
      asset: body.asset,
      provider: body.provider,
      externalWalletId: body.external_wallet_id,
    });

    return reply.status(201).send(toWalletClientPayload(wallet));
  });

  app.post('/:accountId/wallets/evm-transfers', async (request, reply) => {
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(recordEvmTransferSchema, request.body ?? {});
    await walletService.recordEvmTransfer({
      userId: request.session.userId,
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
    if (!request.session) {
      throw new UnauthorizedError();
    }

    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(recordWalletFundingSchema, request.body ?? {});
    await walletService.recordWalletFunding({
      userId: request.session.userId,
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
