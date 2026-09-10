import { evmMonitorAdapter } from '../../adapters/evm-monitor.adapter.js';
import { accountsRepo } from '../../db/repositories/accounts.repo.js';
import { chainTransactionsRepo } from '../../db/repositories/chain-transactions.repo.js';
import { walletsRepo } from '../../db/repositories/wallets.repo.js';
import { formatMoney } from '../../domain/money.js';
import { config } from '../../config/index.js';
import { balanceService } from '../../services/balance.service.js';
import { ledgerService } from '../../services/ledger.service.js';
import {
  ChainTransactionStatus,
  LedgerEventType,
} from '../../types/index.js';
import { isQueueProcessingEnabled, publishEvent } from '../client.js';
import { QUEUE_NAMES } from '../types.js';

export interface EvmConfirmationJob {
  readonly chainTransactionId: string;
  readonly attempt?: number;
}

export async function processEvmConfirmationJob(input: EvmConfirmationJob): Promise<void> {
  const transaction = await chainTransactionsRepo.findById(input.chainTransactionId);
  if (!transaction || transaction.status === ChainTransactionStatus.Confirmed) {
    return;
  }
  if (
    transaction.status === ChainTransactionStatus.Reverted ||
    transaction.status === ChainTransactionStatus.Abandoned
  ) {
    return;
  }

  const observation = await evmMonitorAdapter.observe(transaction);
  if (observation.state === 'reverted' || observation.state === 'mismatch') {
    await chainTransactionsRepo.recordObservation({
      id: transaction.id,
      status:
        observation.state === 'reverted'
          ? ChainTransactionStatus.Reverted
          : ChainTransactionStatus.Abandoned,
      confirmations: observation.confirmations,
      blockNumber: observation.blockNumber,
      logIndex: observation.logIndex,
      failureReason: observation.reason,
    });
    return;
  }

  if (observation.state === 'pending') {
    await chainTransactionsRepo.recordObservation({
      id: transaction.id,
      status: ChainTransactionStatus.Pending,
      confirmations: observation.confirmations,
      blockNumber: observation.blockNumber,
      logIndex: observation.logIndex,
    });

    const attempt = input.attempt ?? 1;
    if (isQueueProcessingEnabled() && attempt < config.EVM_CONFIRMATION_MAX_POLLS) {
      await publishEvent(
        QUEUE_NAMES.EVM_CONFIRM,
        { chainTransactionId: transaction.id, attempt: attempt + 1 },
        {
          delay: config.EVM_CONFIRMATION_POLL_DELAY_MS,
          jobId: `evm-confirm:${transaction.id}:${attempt + 1}`,
        },
      );
    }
    return;
  }

  const confirmed = await chainTransactionsRepo.recordObservation({
    id: transaction.id,
    status: ChainTransactionStatus.Confirmed,
    confirmations: observation.confirmations,
    blockNumber: observation.blockNumber,
    logIndex: observation.logIndex,
    confirmedAt: new Date(),
  });

  const account = await accountsRepo.findById(confirmed.accountId);
  if (!account) {
    throw new Error(`Account ${confirmed.accountId} for chain transaction does not exist`);
  }

  try {
    await ledgerService.appendEvent({
      sessionId: null,
      userId: confirmed.initiatedBy,
      integratorId: account.integratorId,
      accountId: confirmed.accountId,
      chainTransactionId: confirmed.id,
      eventType:
        confirmed.direction === 'in'
          ? LedgerEventType.CryptoDeposit
          : LedgerEventType.CryptoWithdrawal,
      asset: confirmed.amount.asset,
      amount: formatMoney(confirmed.amount),
      amountBase: confirmed.amount.base,
      amountDecimals: confirmed.amount.decimals,
      counterparty: confirmed.direction === 'in' ? confirmed.fromAddress : confirmed.toAddress,
      referenceId: confirmed.txHash,
      txHash: confirmed.txHash,
      metadata: {
        chain: confirmed.chain,
        token_address: confirmed.tokenAddress,
        from_address: confirmed.fromAddress,
        to_address: confirmed.toAddress,
        confirmations: confirmed.confirmations,
        required_confirmations: confirmed.requiredConfirmations,
        log_index: confirmed.logIndex,
        executed_by: 'user',
      },
    });
  } catch (error) {
    // The unique chain_transaction_id index is the idempotency boundary when
    // two confirmation jobs race. Any other database error remains fatal.
    if (
      typeof error !== 'object' ||
      error === null ||
      !('code' in error) ||
      error.code !== '23505'
    ) {
      throw error;
    }
  }

  const wallet = await walletsRepo.findEvmByAccountAndAddress(
    confirmed.accountId,
    confirmed.fromAddress,
  );
  if (wallet) {
    balanceService.invalidateWallet(wallet.id);
  }
}
