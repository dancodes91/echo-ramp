/**
 * Read-only EVM receipt verifier.
 *
 * Submission is never success. A transfer is confirmed only after the receipt
 * contains the exact ERC-20 Transfer log and the configured chain threshold is
 * reached. No provider RPC shape escapes this adapter.
 */
import {
  createPublicClient,
  decodeEventLog,
  erc20Abi,
  getAddress,
  http,
  type Address,
  type Hash,
  type Log,
  type TransactionReceipt,
} from 'viem';

import type { ChainTransaction } from '../types/index.js';
import { requireRpcUrl, toViemChain } from '../lib/chains.js';

export type EvmTransferObservation =
  | {
      readonly state: 'pending';
      readonly confirmations: number;
      readonly blockNumber: number | null;
      readonly logIndex: number | null;
      readonly reason: 'receipt_not_found' | 'confirmations_pending';
    }
  | {
      readonly state: 'confirmed';
      readonly confirmations: number;
      readonly blockNumber: number;
      readonly logIndex: number;
    }
  | {
      readonly state: 'reverted';
      readonly confirmations: number;
      readonly blockNumber: number;
      readonly logIndex: null;
      readonly reason: 'transaction_reverted';
    }
  | {
      readonly state: 'mismatch';
      readonly confirmations: number;
      readonly blockNumber: number;
      readonly logIndex: number | null;
      readonly reason: 'transfer_log_mismatch';
    };

export interface EvmReceiptReader {
  getTransactionReceipt(hash: Hash): Promise<TransactionReceipt | null>;
  getBlockNumber(): Promise<bigint>;
}

function readerForChain(chain: string): EvmReceiptReader {
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(requireRpcUrl(chain)),
  });
  return {
    async getTransactionReceipt(hash) {
      try {
        return await client.getTransactionReceipt({ hash });
      } catch (error) {
        // viem uses a typed error, but checking the stable name also works
        // across minor versions without coupling this adapter to internals.
        if (error instanceof Error && /not found/i.test(`${error.name} ${error.message}`)) {
          return null;
        }
        // RPC URLs can contain API credentials; do not propagate viem's
        // transport message, which may include the full URL.
        throw new Error('EVM receipt RPC request failed');
      }
    },
    async getBlockNumber() {
      try {
        return await client.getBlockNumber();
      } catch {
        throw new Error('EVM block-number RPC request failed');
      }
    },
  };
}

function numericBlock(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('EVM block number exceeds JavaScript safe integer range');
  }
  return Number(value);
}

function confirmationsAt(head: bigint, included: bigint): number {
  if (head < included) {
    return 0;
  }
  return numericBlock(head - included + 1n);
}

function inspectTransferLog(
  receipt: TransactionReceipt,
  expected: ChainTransaction,
): { logIndex: number; matched: boolean } | null {
  const token = getAddress(expected.tokenAddress);
  const from = getAddress(expected.fromAddress);
  const to = getAddress(expected.toAddress);
  let unexpected: number | null = null;

  for (const log of receipt.logs) {
    if (getAddress(log.address) !== token) {
      continue;
    }
    try {
      const decoded = decodeEventLog({
        abi: erc20Abi,
        eventName: 'Transfer',
        data: log.data,
        topics: log.topics,
        strict: true,
      });
      const args = decoded.args as { from: Address; to: Address; value: bigint };
      const logIndex = numericLogIndex(log);
      if (
        getAddress(args.from) === from &&
        getAddress(args.to) === to &&
        args.value === expected.amount.base
      ) {
        return { logIndex, matched: true };
      }
      if (unexpected === null) unexpected = logIndex;
    } catch {
      // A log from the token contract that is not a Transfer is irrelevant.
    }
  }
  return unexpected === null ? null : { logIndex: unexpected, matched: false };
}

function numericLogIndex(log: Log): number {
  // viem currently exposes logIndex as number; tolerate hex/bigint readers in
  // injected tests and alternative transports without accepting a float.
  const value = log.logIndex;
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'bigint') {
    return numericBlock(value);
  }
  if (typeof value === 'string') {
    return numericBlock(BigInt(value));
  }
  throw new Error('Receipt Transfer log has no log index');
}

export class EvmMonitorAdapter {
  constructor(
    private readonly getReader: (chain: string) => EvmReceiptReader = readerForChain,
  ) {}

  async observe(expected: ChainTransaction): Promise<EvmTransferObservation> {
    const reader = this.getReader(expected.chain);
    const receipt = await reader.getTransactionReceipt(expected.txHash as Hash);
    if (!receipt) {
      return {
        state: 'pending',
        confirmations: 0,
        blockNumber: null,
        logIndex: null,
        reason: 'receipt_not_found',
      };
    }

    const blockNumber = numericBlock(receipt.blockNumber);
    const confirmations = confirmationsAt(await reader.getBlockNumber(), receipt.blockNumber);
    if (receipt.status === 'reverted') {
      return {
        state: 'reverted',
        confirmations,
        blockNumber,
        logIndex: null,
        reason: 'transaction_reverted',
      };
    }

    const transfer = inspectTransferLog(receipt, expected);
    if (!transfer) {
      return {
        state: 'mismatch',
        confirmations,
        blockNumber,
        logIndex: null,
        reason: 'transfer_log_mismatch',
      };
    }
    if (!transfer.matched) {
      return {
        state: 'mismatch',
        confirmations,
        blockNumber,
        logIndex: transfer.logIndex,
        reason: 'transfer_log_mismatch',
      };
    }

    if (confirmations < expected.requiredConfirmations) {
      return {
        state: 'pending',
        confirmations,
        blockNumber,
        logIndex: transfer.logIndex,
        reason: 'confirmations_pending',
      };
    }

    return {
      state: 'confirmed',
      confirmations,
      blockNumber,
      logIndex: transfer.logIndex,
    };
  }
}

export const evmMonitorAdapter = new EvmMonitorAdapter();
