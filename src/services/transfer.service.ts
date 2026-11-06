import { createHash } from 'node:crypto';

import { getXrplMonitorAdapter } from '../adapters/xrpl-monitor.adapter.js';
import { transfersRepo } from '../db/repositories/transfers.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { tryResolveRlusdNetworkConfig } from '../lib/xrpl-rlusd.js';
import { isEvmWalletChain } from '../lib/wallet-chain.js';
import { isValidEvmAddress } from '../lib/evm-address.js';
import { requireToken } from '../lib/tokens.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { accountCapabilityService } from './account-capability.service.js';
import { AccountCapability } from '../domain/account-eligibility.js';
import { auditService } from './audit.service.js';
import { complianceScreeningService } from './compliance-screening.service.js';
import { ledgerService } from './ledger.service.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import { publishEvent } from '../queue/client.js';
import { QUEUE_NAMES } from '../queue/types.js';
import {
  AccountAccessRole,
  EchoTransfer,
  LedgerEventType,
  SessionDirection,
  SessionState,
  TransferStatus,
} from '../types/index.js';
import { AppError } from '../errors/app.error.js';

export interface TransferPaymentInstructions {
  kind: 'xrpl';
  transferId: string;
  network: string;
  wsUrl: string;
  sourceAddress: string;
  destination: string;
  destinationTag: number | null;
  memo: string | null;
  amount: string;
  currency: string;
  issuer: string;
  asset: string;
  faucetEnabled: boolean;
}

export interface EvmTransferPaymentInstructions {
  kind: 'evm_erc20';
  transferId: string;
  chainId: string;
  token: string;
  sourceAddress: string;
  to: string;
  amount: string;
  decimals: number;
  asset: string;
  memo: string | null;
}

export interface InitiateTransferInput {
  sessionId: string;
  userId: string;
  integratorId: string;
  sourceWalletId: string;
  destinationWalletId: string;
  amount: string;
}

export class TransferService {
  async initiateTransfer(input: InitiateTransferInput): Promise<EchoTransfer> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session || session.userId !== input.userId) {
      throw new TransferError('session_not_found', 'Session not found', 404);
    }
    await businessStandingService.requireBusinessMovement(session.accountId);

    if (session.direction !== SessionDirection.WalletToWallet) {
      throw new TransferError(
        'invalid_direction',
        'Transfers are only available for wallet-to-wallet sessions',
        422,
      );
    }
    const existing = await transfersRepo.findBySessionId(input.sessionId);
    if (existing && existing.status !== TransferStatus.Failed) {
      throw new TransferError('transfer_exists', 'A transfer already exists for this session', 409);
    }

    const sourceWallet = await walletsRepo.findById(input.sourceWalletId);
    const destinationWallet = await walletsRepo.findById(input.destinationWalletId);

    if (
      !sourceWallet ||
      !destinationWallet
    ) {
      throw new TransferError('wallet_not_found', 'Source or destination wallet not found', 404);
    }
    if (sourceWallet.accountId !== session.accountId) {
      throw new TransferError(
        'source_account_mismatch',
        'Source wallet is not bound to the session account',
        403,
      );
    }

    await accountService.requireAccess(
      input.userId,
      sourceWallet.accountId,
      AccountAccessRole.Admin,
    );
    await accountService.requireAccess(
      input.userId,
      destinationWallet.accountId,
      AccountAccessRole.Viewer,
    );
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: session.accountId,
      capability: AccountCapability.WalletTransfer,
    });

    if (sourceWallet.id === destinationWallet.id) {
      throw new TransferError(
        'invalid_wallets',
        'Source and destination wallets must be different',
        422,
      );
    }

    const sourceIsEvm = isEvmWalletChain(sourceWallet.chain);
    const destinationIsEvm = isEvmWalletChain(destinationWallet.chain);
    if (sourceIsEvm !== destinationIsEvm) {
      throw new TransferError('chain_mismatch', 'Both wallets must use the same chain family', 422);
    }
    if (sourceIsEvm) {
      if (
        sourceWallet.chain.toLowerCase() !== destinationWallet.chain.toLowerCase() ||
        !isValidEvmAddress(sourceWallet.address) ||
        !isValidEvmAddress(destinationWallet.address)
      ) {
        throw new TransferError(
          'invalid_wallet_address',
          'EVM wallets must be valid and use the same chain',
          422,
        );
      }
    } else {
      const xrpl = getXrplMonitorAdapter();
      if (!xrpl.validateAddress(sourceWallet.address) || !xrpl.validateAddress(destinationWallet.address)) {
        throw new TransferError('invalid_wallet_address', 'Wallet address is not a valid XRPL address', 422);
      }
    }

    const transfer = await transfersRepo.create({
      sessionId: input.sessionId,
      sourceWalletId: sourceWallet.id,
      destinationWalletId: destinationWallet.id,
      sourceAccountId: sourceWallet.accountId,
      destinationAccountId: destinationWallet.accountId,
      asset: session.sourceAsset,
      amount: input.amount,
      txHash: null,
      status: TransferStatus.Pending,
      idempotencyKey: null,
      requestFingerprint: null,
    });

    return this.runWalletScreening(transfer);
  }

  private async runWalletScreening(transfer: EchoTransfer): Promise<EchoTransfer> {
    const [sourceWallet, destinationWallet] = await Promise.all([
      walletsRepo.findById(transfer.sourceWalletId),
      walletsRepo.findById(transfer.destinationWalletId),
    ]);
    if (!sourceWallet || !destinationWallet) {
      await transfersRepo.updateStatus(transfer.id, TransferStatus.Failed);
      throw new TransferError('wallet_not_found', 'Source or destination wallet not found', 404);
    }
    try {
      await complianceScreeningService.screenAddress({
        transferId: transfer.id,
        chain: sourceWallet.chain,
        address: sourceWallet.address,
        role: 'source',
      });
      await complianceScreeningService.screenAddress({
        transferId: transfer.id,
        chain: destinationWallet.chain,
        address: destinationWallet.address,
        role: 'destination',
      });
    } catch (error) {
      await transfersRepo.updateStatus(transfer.id, TransferStatus.Failed);
      throw error;
    }
    const submitted = await transfersRepo.updateStatus(transfer.id, TransferStatus.Submitted);
    const session = submitted.sessionId
      ? await sessionsRepo.findById(submitted.sessionId)
      : null;
    if (session) {
      await webhookDispatcherService.dispatch(session.integratorId, {
        eventType: 'transfer_screening_passed',
        sessionId: session.id,
        data: {
          transfer_id: submitted.id,
          source_wallet_id: submitted.sourceWalletId,
          destination_wallet_id: submitted.destinationWalletId,
          amount: submitted.amount,
          asset: submitted.asset,
        },
        timestamp: new Date(),
      });
    }
    return submitted;
  }

  async initiateAccountTransfer(input: {
    userId: string;
    accountId: string;
    sourceWalletId: string;
    destinationWalletId: string;
    amount: string;
    idempotencyKey: string;
  }): Promise<EchoTransfer> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.WalletTransfer,
    });
    const sourceWallet = await walletsRepo.findById(input.sourceWalletId);
    const destinationWallet = await walletsRepo.findById(input.destinationWalletId);
    if (!sourceWallet || !destinationWallet) {
      throw new TransferError('wallet_not_found', 'Source or destination wallet not found', 404);
    }
    if (sourceWallet.accountId !== input.accountId) {
      throw new TransferError('source_account_mismatch', 'Source wallet is not on the active account', 403);
    }
    await accountService.requireAccess(
      input.userId,
      destinationWallet.accountId,
      AccountAccessRole.Viewer,
    );
    this.assertCompatibleWallets(sourceWallet, destinationWallet);
    if (isEvmWalletChain(sourceWallet.chain)) {
      throw new TransferError(
        'account_transfer_chain_unsupported',
        'Account-scoped transfers currently support XRPL only',
        422,
      );
    }
    const requestFingerprint = createHash('sha256')
      .update(JSON.stringify({
        source_wallet_id: input.sourceWalletId,
        destination_wallet_id: input.destinationWalletId,
        amount: input.amount,
      }))
      .digest('hex');
    const created = await transfersRepo.createAccountScoped({
      sourceWalletId: sourceWallet.id,
      destinationWalletId: destinationWallet.id,
      sourceAccountId: sourceWallet.accountId,
      asset: sourceWallet.asset,
      amount: input.amount,
      idempotencyKey: input.idempotencyKey,
      requestFingerprint,
    });
    const persisted =
      created ??
      (await transfersRepo.findBySourceAccountAndIdempotencyKey(
        input.accountId,
        input.idempotencyKey,
      ).then((transfer) => transfer ? { transfer, created: false } : null));
    if (!persisted) {
      throw new TransferError('wallet_not_found', 'Source or destination wallet not found', 404);
    }
    if (persisted.transfer.requestFingerprint !== requestFingerprint) {
      throw new TransferError(
        'idempotency_key_reused',
        'Idempotency key was already used for a different transfer request',
        409,
      );
    }
    return persisted.created
      ? this.runWalletScreening(persisted.transfer)
      : persisted.transfer;
  }

  async getAccountTransfer(
    transferId: string,
    accountId: string,
    userId: string,
  ): Promise<EchoTransfer | null> {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    return transfersRepo.findByIdForSourceAccount(transferId, accountId);
  }

  async confirmAccountTransfer(input: {
    transferId: string;
    accountId: string;
    userId: string;
    txHash: string;
  }): Promise<EchoTransfer> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Admin);
    const transfer = await transfersRepo.findByIdForSourceAccount(input.transferId, input.accountId);
    if (!transfer) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }
    return this.submitConfirmation(transfer, input.txHash);
  }

  async confirmTransfer(
    transferId: string,
    sessionId: string,
    userId: string,
    txHash: string,
  ): Promise<EchoTransfer> {
    const transfer = await transfersRepo.findByIdForSession(transferId, sessionId);
    if (!transfer) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }

    const session = await sessionsRepo.findById(sessionId);
    if (!session || session.userId !== userId) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }

    return this.submitConfirmation(transfer, txHash);
  }

  async getTransfer(transferId: string, sessionId: string): Promise<EchoTransfer | null> {
    return transfersRepo.findByIdForSession(transferId, sessionId);
  }

  /**
   * Server-authoritative XRPL / RLUSD payment instructions for a W2W transfer.
   * Widget builds TrustSet/Payment from this payload — never invents issuer/network.
   */
  async getPaymentInstructions(
    transferId: string,
    sessionId: string,
    userId: string,
  ): Promise<TransferPaymentInstructions | EvmTransferPaymentInstructions> {
    const transfer = await transfersRepo.findByIdForSession(transferId, sessionId);
    if (!transfer) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }

    const session = await sessionsRepo.findById(sessionId);
    if (!session || session.userId !== userId) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }

    if (session.direction !== SessionDirection.WalletToWallet) {
      throw new TransferError(
        'invalid_direction',
        'Payment instructions are only available for wallet-to-wallet transfers',
        422,
      );
    }

    return this.buildPaymentInstructions(transfer, userId);
  }

  async getAccountPaymentInstructions(input: {
    transferId: string;
    accountId: string;
    userId: string;
  }): Promise<TransferPaymentInstructions | EvmTransferPaymentInstructions> {
    const transfer = await transfersRepo.findByIdForSourceAccount(input.transferId, input.accountId);
    if (!transfer) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }
    await accountCapabilityService.assertAllowed({
      userId: input.userId,
      accountId: input.accountId,
      capability: AccountCapability.WalletTransfer,
    });
    return this.buildPaymentInstructions(transfer, input.userId);
  }

  private async buildPaymentInstructions(
    transfer: EchoTransfer,
    userId: string,
  ): Promise<TransferPaymentInstructions | EvmTransferPaymentInstructions> {
    const sourceWallet = await walletsRepo.findById(transfer.sourceWalletId);
    const destinationWallet = await walletsRepo.findById(transfer.destinationWalletId);
    if (
      !sourceWallet ||
      !destinationWallet
    ) {
      throw new TransferError('wallet_not_found', 'Source or destination wallet not found', 404);
    }

    await accountService.requireAccess(userId, sourceWallet.accountId, AccountAccessRole.Admin);
    await accountService.requireAccess(userId, destinationWallet.accountId, AccountAccessRole.Viewer);

    if (isEvmWalletChain(sourceWallet.chain)) {
      if (transfer.sessionId === null) {
        throw new TransferError(
          'account_transfer_chain_unsupported',
          'Account-scoped transfers currently support XRPL only',
          422,
        );
      }
      if (
        !isEvmWalletChain(destinationWallet.chain) ||
        sourceWallet.chain.toLowerCase() !== destinationWallet.chain.toLowerCase()
      ) {
        throw new TransferError('chain_mismatch', 'EVM wallets must use the same chain', 422);
      }
      const chain = sourceWallet.chain.toLowerCase();
      const token = requireToken(chain, transfer.asset);
      return {
        kind: 'evm_erc20',
        transferId: transfer.id,
        chainId: chain,
        token: token.address,
        sourceAddress: sourceWallet.address,
        to: destinationWallet.address,
        amount: transfer.amount,
        decimals: token.decimals,
        asset: token.symbol,
        memo: transfer.id,
      };
    }

    const resolved = tryResolveRlusdNetworkConfig();
    if (!resolved.ok) {
      throw new TransferError('xrpl_config_invalid', resolved.error, 422);
    }
    const xrpl = resolved.config;

    return {
      kind: 'xrpl',
      transferId: transfer.id,
      network: xrpl.network,
      wsUrl: xrpl.wsUrl,
      sourceAddress: sourceWallet.address,
      destination: destinationWallet.address,
      destinationTag: null,
      memo: transfer.id,
      amount: transfer.amount,
      currency: xrpl.currency,
      issuer: xrpl.issuer,
      asset: transfer.asset,
      faucetEnabled: xrpl.faucetEnabled,
    };
  }

  private assertCompatibleWallets(
    sourceWallet: NonNullable<Awaited<ReturnType<typeof walletsRepo.findById>>>,
    destinationWallet: NonNullable<Awaited<ReturnType<typeof walletsRepo.findById>>>,
  ): void {
    if (sourceWallet.id === destinationWallet.id) {
      throw new TransferError('invalid_wallets', 'Source and destination wallets must be different', 422);
    }
    const sourceIsEvm = isEvmWalletChain(sourceWallet.chain);
    const destinationIsEvm = isEvmWalletChain(destinationWallet.chain);
    if (sourceIsEvm !== destinationIsEvm) {
      throw new TransferError('chain_mismatch', 'Both wallets must use the same chain family', 422);
    }
    if (
      sourceIsEvm &&
      (sourceWallet.chain.toLowerCase() !== destinationWallet.chain.toLowerCase() ||
        !isValidEvmAddress(sourceWallet.address) ||
        !isValidEvmAddress(destinationWallet.address))
    ) {
      throw new TransferError('invalid_wallet_address', 'EVM wallets must be valid and use the same chain', 422);
    }
    if (!sourceIsEvm) {
      const xrpl = getXrplMonitorAdapter();
      if (!xrpl.validateAddress(sourceWallet.address) || !xrpl.validateAddress(destinationWallet.address)) {
        throw new TransferError('invalid_wallet_address', 'Wallet address is not a valid XRPL address', 422);
      }
    }
  }

  private async submitConfirmation(transfer: EchoTransfer, txHash: string): Promise<EchoTransfer> {
    if (transfer.sessionId === null) {
      const sourceWallet = await walletsRepo.findById(transfer.sourceWalletId);
      if (sourceWallet && isEvmWalletChain(sourceWallet.chain)) {
        throw new TransferError(
          'account_transfer_chain_unsupported',
          'Account-scoped transfers currently support XRPL only',
          422,
        );
      }
    }
    if (transfer.status !== TransferStatus.Submitted) {
      throw new TransferError(
        'invalid_transfer_state',
        `Transfer must be in screening_passed state, got ${transfer.status}`,
        409,
      );
    }
    await transfersRepo.updateStatus(transfer.id, TransferStatus.Submitted, txHash);
    await publishEvent(
      QUEUE_NAMES.TRANSFER_CONFIRM,
      { transferId: transfer.id, txHash },
      { jobId: `transfer-confirm:${transfer.id}:${txHash}` },
    );
    const { isQueueProcessingEnabled } = await import('../queue/client.js');
    if (isQueueProcessingEnabled()) {
      await processTransferConfirmation({ transferId: transfer.id, txHash });
    }
    const updated = await transfersRepo.findById(transfer.id);
    if (!updated) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }
    return updated;
  }
}

export async function processTransferConfirmation(input: {
  transferId: string;
  txHash: string;
}): Promise<void> {
  const transfer = await transfersRepo.findById(input.transferId);
  if (!transfer || transfer.status === TransferStatus.Confirmed) {
    return;
  }

  const session = transfer.sessionId ? await sessionsRepo.findById(transfer.sessionId) : null;
  if (transfer.sessionId && !session) return;

  const sourceWallet = await walletsRepo.findById(transfer.sourceWalletId);
  const destinationWallet = await walletsRepo.findById(transfer.destinationWalletId);
  if (!sourceWallet || !destinationWallet) {
    await transfersRepo.updateStatus(transfer.id, TransferStatus.Failed, input.txHash);
    return;
  }

  const xrpl = getXrplMonitorAdapter();
  const verification = await xrpl.verifyTransferTransaction(
    input.txHash,
    sourceWallet.address,
    destinationWallet.address,
    transfer.amount,
  );

  if (!verification.valid) {
    await transfersRepo.updateStatus(transfer.id, TransferStatus.Failed, input.txHash);
    if (session) {
      await webhookDispatcherService.dispatch(session.integratorId, {
        eventType: 'failed',
        sessionId: session.id,
        data: {
          transfer_id: transfer.id,
          reason: verification.reason ?? 'tx_verification_failed',
        },
        timestamp: new Date(),
      });
    }
    return;
  }

  await transfersRepo.updateStatus(transfer.id, TransferStatus.Confirmed, input.txHash);

  await auditService.record({
    actorType: 'system',
    actorId: session?.userId,
    action: 'transfer.confirmed',
    resourceType: 'transfer',
    resourceId: transfer.id,
    changes: {
      session_id: session?.id ?? null,
      tx_hash: input.txHash,
      amount: transfer.amount,
      asset: transfer.asset,
    },
  });

  await ledgerService.appendEvent({
    sessionId: session?.id ?? null,
    accountId: transfer.sourceAccountId,
    eventType: LedgerEventType.InternalTransfer,
    asset: transfer.asset,
    amount: transfer.amount,
    counterparty: 'xrpl',
    referenceId: input.txHash,
    transferId: transfer.id,
    txHash: input.txHash,
    metadata: {
      source_wallet_id: transfer.sourceWalletId,
      destination_wallet_id: transfer.destinationWalletId,
      source_account_id: transfer.sourceAccountId,
      destination_account_id: transfer.destinationAccountId,
      source_address: sourceWallet.address,
      destination_address: destinationWallet.address,
      executed_by: 'user',
    },
  });

  if (session && session.state !== SessionState.Completed) {
    try {
      await sessionStateMachine.transition(session.id, SessionState.Completed, 'transfer_completed', {
        transfer_id: transfer.id,
        tx_hash: input.txHash,
      });
    } catch {
      // Session may already be terminal from a concurrent confirm
    }
  }

  if (session) {
    await webhookDispatcherService.dispatch(session.integratorId, {
      eventType: 'transfer_completed',
      sessionId: session.id,
      data: {
        transfer_id: transfer.id,
        tx_hash: input.txHash,
        amount: transfer.amount,
        asset: transfer.asset,
      },
      timestamp: new Date(),
    });
  }
}

export class TransferError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'TransferError';
  }
}

export const transferService = new TransferService();
