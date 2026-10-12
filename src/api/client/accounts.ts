import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';

import { AppError, UnauthorizedError } from '../../errors/app.error.js';
import { parseBody, parseParams } from '../../lib/validate.js';
import { toWalletClientPayload } from '../../lib/session-response.js';
import { accountIdParamsSchema } from '../../schemas/accounts.schema.js';
import { verificationActionSchema } from '../../schemas/verification.schema.js';
import { bindSettlementSchema } from '../../schemas/settlement.schema.js';
import { upsertKybPackSchema } from '../../schemas/kyb-pack.schema.js';
import {
  recordEvmTransferSchema,
  recordWalletFundingSchema,
  registerWalletSchema,
  synchronizePrivyWalletSchema,
} from '../../schemas/wallets.schema.js';
import { AccountAccessRole } from '../../types/index.js';
import { accountService } from '../../services/account.service.js';
import { accountCapabilityService } from '../../services/account-capability.service.js';
import { walletService } from '../../services/wallet.service.js';
import { bankLinksRepo } from '../../db/repositories/bank-links.repo.js';
import { BankLinkStatus } from '../../types/index.js';
import { balanceService } from '../../services/balance.service.js';
import { verificationService } from '../../services/verification.service.js';
import { fiatService } from '../../services/fiat.service.js';
import { swapService } from '../../services/swap.service.js';
import { walletTransferService } from '../../services/wallet-transfer.service.js';
import { earnService } from '../../services/earn.service.js';
import { settlementService } from '../../services/settlement.service.js';
import { kybPackService } from '../../services/kyb-pack.service.js';
import {
  createPayoutSchema,
  ensureDepositAccountSchema,
  payoutActionParamsSchema,
  registerPayoutAccountSchema,
} from '../../schemas/fiat.schema.js';
import {
  defiActionParamsSchema,
  earnActionSchema,
  earnClaimSchema,
  earnVaultParamsSchema,
  executeSwapSchema,
  executeWalletTransferSchema,
  quoteSwapSchema,
  quoteWalletTransferSchema,
} from '../../schemas/defi.schema.js';
import type { WalletActionView } from '../../services/wallet-action-lifecycle.js';
import {
  accountTransferParamsSchema,
  confirmTransferSchema,
  initiateTransferSchema,
} from '../../schemas/transfers.schema.js';
import { transferService } from '../../services/transfer.service.js';
import { toTransferResponse } from '../../lib/transfer-response.js';

function principal(request: FastifyRequest) {
  if (!request.principal) {
    throw new UnauthorizedError();
  }
  return request.principal;
}

function toDepositAccountPayload(account: Awaited<ReturnType<typeof fiatService.ensureDepositAccount>>) {
  const instruction = account.instruction;
  return {
    id: account.id,
    currency: account.currency,
    rail: account.rail,
    status: account.status,
    reusable: account.reusable,
    destination: account.destination,
    display: account.display,
    instruction: instruction
      ? {
          kind: instruction.kind,
          reusable: instruction.reusable,
          account_name: instruction.accountName,
          account_number: instruction.accountNumber,
          bank_name: instruction.bankName,
          routing_number: instruction.routingNumber,
          iban: instruction.iban,
          bic: instruction.bic,
          reference: instruction.reference,
          expires_at: instruction.expiresAt?.toISOString() ?? null,
        }
      : null,
  };
}

function toPayoutAccountPayload(account: Awaited<ReturnType<typeof fiatService.registerPayoutAccount>>) {
  return {
    id: account.id,
    currency: account.currency,
    rail: account.rail,
    country: account.country,
    holder_name: account.holderName,
    masked_identifier: account.maskedIdentifier,
    status: account.status,
    verification_status: account.verificationStatus,
  };
}

function toWalletActionPayload(
  action: Awaited<ReturnType<typeof fiatService.createPayout>> | WalletActionView,
) {
  const defi = action as WalletActionView;
  return {
    id: action.id,
    kind: action.kind,
    status: action.status,
    provider_status: action.providerStatus,
    amount: action.amount,
    asset: action.asset,
    decimals: action.decimals,
    target_amount: defi.targetAmount ?? null,
    target_asset: defi.targetAsset ?? null,
    target_decimals: defi.targetDecimals ?? null,
    target_chain: defi.targetChain ?? null,
    chain: defi.chain ?? null,
    tx_hash: action.txHash,
    failure_reason: action.failureReason,
    retryable: action.retryable,
    expires_at: defi.expiresAt ?? null,
    created_at: action.createdAt.toISOString(),
    confirmed_at: action.confirmedAt?.toISOString() ?? null,
  };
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

  app.get('/:accountId/capabilities', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const capabilities = await accountCapabilityService.getForActor({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send(capabilities);
  });

  app.get('/:accountId/settlement-destination', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const view = await settlementService.getView({
      userId: actor.userId,
      accountId,
      sessionId: actor.sessionId,
    });
    return reply.status(200).send(view);
  });

  app.post('/:accountId/settlement-destination', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(bindSettlementSchema, request.body ?? {});
    if (actor.sessionId) {
      const view = await settlementService.assertSessionUnchanged({
        sessionId: actor.sessionId,
        body,
      });
      return reply.status(200).send(view);
    }
    const view = await settlementService.bindForPlatform({
      userId: actor.userId,
      accountId,
      body,
    });
    return reply.status(200).send(view);
  });

  app.get('/:accountId/kyb-pack', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const view = await kybPackService.getView({ userId: actor.userId, accountId });
    return reply.status(200).send(view);
  });

  app.put('/:accountId/kyb-pack', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(upsertKybPackSchema, request.body ?? {});
    const view = await kybPackService.upsert({
      userId: actor.userId,
      accountId,
      pack: body.pack,
      submit: body.submit === true,
    });
    return reply.status(200).send(view);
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

  // First-party platform transfers are account-scoped. They deliberately do
  // not create or advance a ramp session.
  app.post('/:accountId/transfers', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(initiateTransferSchema, request.body ?? {});
    const header = request.headers['idempotency-key'];
    const idempotencyKey = Array.isArray(header) ? header[0] : header;
    if (!idempotencyKey) {
      throw new AppError('missing_idempotency_key', 'Idempotency-Key header is required', 400);
    }
    if (idempotencyKey.length > 255) {
      throw new AppError('invalid_idempotency_key', 'Idempotency-Key is too long', 400);
    }
    if (body.idempotency_key && body.idempotency_key !== idempotencyKey) {
      throw new AppError(
        'idempotency_key_mismatch',
        'Body idempotency_key must match Idempotency-Key header',
        400,
      );
    }
    const transfer = await transferService.initiateAccountTransfer({
      userId: actor.userId,
      accountId,
      sourceWalletId: body.source_wallet_id,
      destinationWalletId: body.destination_wallet_id,
      amount: body.amount,
      idempotencyKey,
    });
    return reply.status(201).send(toTransferResponse(transfer));
  });

  app.get('/:accountId/transfers/:transferId/payment-instructions', async (request, reply) => {
    const actor = principal(request);
    const { accountId, transferId } = parseParams(accountTransferParamsSchema, request.params);
    const instructions = await transferService.getAccountPaymentInstructions({
      userId: actor.userId,
      accountId,
      transferId,
    });
    return reply.status(200).send(
      instructions.kind === 'evm_erc20'
        ? {
            kind: instructions.kind,
            transfer_id: instructions.transferId,
            chain_id: instructions.chainId,
            token: instructions.token,
            source_address: instructions.sourceAddress,
            to: instructions.to,
            amount: instructions.amount,
            decimals: instructions.decimals,
            asset: instructions.asset,
            memo: instructions.memo,
          }
        : {
            kind: instructions.kind,
            transfer_id: instructions.transferId,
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
          },
    );
  });

  app.get('/:accountId/transfers/:transferId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, transferId } = parseParams(accountTransferParamsSchema, request.params);
    const transfer = await transferService.getAccountTransfer(transferId, accountId, actor.userId);
    if (!transfer) {
      return reply.status(404).send({
        error_code: 'transfer_not_found',
        message: 'Transfer not found',
      });
    }
    return reply.status(200).send(toTransferResponse(transfer));
  });

  app.post('/:accountId/transfers/:transferId/confirm', async (request, reply) => {
    const actor = principal(request);
    const { accountId, transferId } = parseParams(accountTransferParamsSchema, request.params);
    const body = parseBody(confirmTransferSchema, request.body ?? {});
    const transfer = await transferService.confirmAccountTransfer({
      userId: actor.userId,
      accountId,
      transferId,
      txHash: body.tx_hash,
    });
    return reply.status(200).send(toTransferResponse(transfer));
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

  app.post('/:accountId/fiat/deposit-accounts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(ensureDepositAccountSchema, request.body ?? {});
    const account = await fiatService.ensureDepositAccount({
      userId: actor.userId,
      accountId,
      currency: body.currency,
    });
    return reply.status(200).send(toDepositAccountPayload(account));
  });

  app.get('/:accountId/fiat/deposit-accounts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const accounts = await fiatService.listDepositAccounts({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({
      deposit_accounts: accounts.map(toDepositAccountPayload),
    });
  });

  app.get('/:accountId/fiat/card-onramp', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const destination = await fiatService.cardOnrampDestination({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({
      destination: destination.destination,
      source: destination.source,
      environment: destination.environment,
    });
  });

  app.post('/:accountId/fiat/payout-accounts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(registerPayoutAccountSchema, request.body ?? {});
    const account = await fiatService.registerPayoutAccount({
      userId: actor.userId,
      accountId,
      rail: body.rail,
      currency: body.currency,
      countryCode: body.country,
      accountHolderName: body.account_holder_name,
      bankName: body.bank_name,
      details: body.details,
      address: body.address,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toPayoutAccountPayload(account));
  });

  app.get('/:accountId/fiat/payout-accounts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const accounts = await fiatService.listPayoutAccounts({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({
      payout_accounts: accounts.map(toPayoutAccountPayload),
    });
  });

  app.post('/:accountId/fiat/payouts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(createPayoutSchema, request.body ?? {});
    const action = await fiatService.createPayout({
      userId: actor.userId,
      accountId,
      payoutAccountId: body.payout_account_id,
      amount: body.amount,
      asset: body.asset,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/fiat/payouts', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const payouts = await fiatService.listPayouts({
      userId: actor.userId,
      accountId,
    });
    return reply.status(200).send({
      payouts: payouts.map(toWalletActionPayload),
    });
  });

  app.post('/:accountId/swaps/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(quoteSwapSchema, request.body ?? {});
    const action = await swapService.quote({
      userId: actor.userId,
      accountId,
      fromAsset: body.from_asset,
      fromChain: body.from_chain,
      toAsset: body.to_asset,
      toChain: body.to_chain,
      amount: body.amount,
      amountSide: body.amount_side ?? 'from',
      slippageBps: body.slippage_bps,
    });
    return reply.status(200).send(toWalletActionPayload(action));
  });

  app.post('/:accountId/swaps', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(executeSwapSchema, request.body ?? {});
    const action = await swapService.execute({
      userId: actor.userId,
      accountId,
      quoteId: body.quote_id,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/swaps', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const swaps = await swapService.list({ userId: actor.userId, accountId });
    return reply.status(200).send({ swaps: swaps.map(toWalletActionPayload) });
  });

  app.get('/:accountId/swaps/:actionId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, actionId } = parseParams(defiActionParamsSchema, request.params);
    const action = await swapService.get({ userId: actor.userId, accountId, actionId });
    return reply.status(200).send(toWalletActionPayload(action));
  });

  app.post('/:accountId/wallet-transfers/quote', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(quoteWalletTransferSchema, request.body ?? {});
    const action = await walletTransferService.quote({
      userId: actor.userId,
      accountId,
      amount: body.amount,
      asset: body.asset,
      chain: body.chain,
      toAddress: body.to_address,
      destinationChain: body.destination_chain,
      destinationAsset: body.destination_asset,
      amountType: body.amount_type,
      slippageBps: body.slippage_bps,
    });
    return reply.status(200).send(toWalletActionPayload(action));
  });

  app.post('/:accountId/wallet-transfers', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(executeWalletTransferSchema, request.body ?? {});
    const action = await walletTransferService.execute({
      userId: actor.userId,
      accountId,
      quoteId: body.quote_id,
      amount: body.amount,
      asset: body.asset,
      chain: body.chain,
      toAddress: body.to_address,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/wallet-transfers', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const transfers = await walletTransferService.list({ userId: actor.userId, accountId });
    return reply.status(200).send({ transfers: transfers.map(toWalletActionPayload) });
  });

  app.get('/:accountId/wallet-transfers/:actionId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, actionId } = parseParams(defiActionParamsSchema, request.params);
    const action = await walletTransferService.get({ userId: actor.userId, accountId, actionId });
    return reply.status(200).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/earn/vaults', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const vaults = await earnService.listVaults({ userId: actor.userId, accountId });
    return reply.status(200).send({ vaults });
  });

  app.get('/:accountId/earn/vaults/:vaultId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, vaultId } = parseParams(earnVaultParamsSchema, request.params);
    const vault = await earnService.getVault({ userId: actor.userId, accountId, vaultId });
    return reply.status(200).send(vault);
  });

  app.get('/:accountId/earn/positions', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const positions = await earnService.listPositions({ userId: actor.userId, accountId });
    return reply.status(200).send({ positions });
  });

  app.post('/:accountId/earn/deposits', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(earnActionSchema, request.body ?? {});
    const action = await earnService.deposit({
      userId: actor.userId,
      accountId,
      vaultId: body.vault_id,
      amount: body.amount,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.post('/:accountId/earn/withdrawals', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(earnActionSchema, request.body ?? {});
    const action = await earnService.withdraw({
      userId: actor.userId,
      accountId,
      vaultId: body.vault_id,
      amount: body.amount,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.post('/:accountId/earn/claims', async (request, reply) => {
    const actor = principal(request);
    const { accountId } = parseParams(accountIdParamsSchema, request.params);
    const body = parseBody(earnClaimSchema, request.body ?? {});
    const action = await earnService.claim({
      userId: actor.userId,
      accountId,
      vaultId: body.vault_id,
      userToken: body.user_token,
      idempotencyKey: body.idempotency_key,
    });
    return reply.status(201).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/earn/actions/:actionId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, actionId } = parseParams(defiActionParamsSchema, request.params);
    const action = await earnService.getAction({ userId: actor.userId, accountId, actionId });
    return reply.status(200).send(toWalletActionPayload(action));
  });

  app.get('/:accountId/fiat/payouts/:actionId', async (request, reply) => {
    const actor = principal(request);
    const { accountId, actionId } = parseParams(payoutActionParamsSchema, request.params);
    const action = await fiatService.getPayout({
      userId: actor.userId,
      accountId,
      actionId,
    });
    return reply.status(200).send(toWalletActionPayload(action));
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
