import { getXrplMonitorAdapter } from '../adapters/xrpl-monitor.adapter.js';
import { transfersRepo } from '../db/repositories/transfers.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { tryResolveRlusdNetworkConfig } from '../lib/xrpl-rlusd.js';
import { isEvmWalletChain } from '../lib/wallet-chain.js';
import { isValidEvmAddress } from '../lib/evm-address.js';
import { requireToken } from '../lib/tokens.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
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

    if (session.direction !== SessionDirection.WalletToWallet) {
      throw new TransferError(
        'invalid_direction',
        'Transfers are only available for wallet-to-wallet sessions',
        422,
      );
    }
    await accountService.requireActiveAccount(session.accountId);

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
    });

    return this.runWalletScreeningStub(transfer);
  }

  private async runWalletScreeningStub(transfer: EchoTransfer): Promise<EchoTransfer> {
    const submitted = await transfersRepo.updateStatus(transfer.id, TransferStatus.Submitted);
    const session = await sessionsRepo.findById(submitted.sessionId);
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

    if (transfer.status !== TransferStatus.Submitted) {
      throw new TransferError(
        'invalid_transfer_state',
        `Transfer must be in screening_passed state, got ${transfer.status}`,
        409,
      );
    }

    await transfersRepo.updateStatus(transferId, TransferStatus.Submitted, txHash);

    await publishEvent(QUEUE_NAMES.TRANSFER_CONFIRM, { transferId, txHash }, {
      jobId: `transfer-confirm:${transferId}:${txHash}`,
    });

    // When QUEUE_ENABLED, publishEvent only enqueues — run verification now so the
    // client gets a completed/failed result without requiring a worker process.
    const { isQueueProcessingEnabled } = await import('../queue/client.js');
    if (isQueueProcessingEnabled()) {
      await processTransferConfirmation({ transferId, txHash });
    }

    const updated = await transfersRepo.findById(transferId);
    if (!updated) {
      throw new TransferError('transfer_not_found', 'Transfer not found', 404);
    }
    return updated;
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
}

export async function processTransferConfirmation(input: {
  transferId: string;
  txHash: string;
}): Promise<void> {
  const transfer = await transfersRepo.findById(input.transferId);
  if (!transfer || transfer.status === TransferStatus.Confirmed) {
    return;
  }

  const session = await sessionsRepo.findById(transfer.sessionId);
  if (!session) {
    return;
  }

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
    await webhookDispatcherService.dispatch(session.integratorId, {
      eventType: 'failed',
      sessionId: session.id,
      data: {
        transfer_id: transfer.id,
        reason: verification.reason ?? 'tx_verification_failed',
      },
      timestamp: new Date(),
    });
    return;
  }

  await transfersRepo.updateStatus(transfer.id, TransferStatus.Confirmed, input.txHash);

  await auditService.record({
    actorType: 'system',
    actorId: session.userId,
    action: 'transfer.confirmed',
    resourceType: 'transfer',
    resourceId: transfer.id,
    changes: {
      session_id: session.id,
      tx_hash: input.txHash,
      amount: transfer.amount,
      asset: transfer.asset,
    },
  });

  await ledgerService.appendEvent({
    sessionId: session.id,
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

  if (session.state !== SessionState.Completed) {
    try {
      await sessionStateMachine.transition(session.id, SessionState.Completed, 'transfer_completed', {
        transfer_id: transfer.id,
        tx_hash: input.txHash,
      });
    } catch {
      // Session may already be terminal from a concurrent confirm
    }
  }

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

export class TransferError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'TransferError';
  }
}

export const transferService = new TransferService();
