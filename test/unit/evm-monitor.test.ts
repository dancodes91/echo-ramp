import { describe, expect, it } from 'vitest';
import {
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  type TransactionReceipt,
} from 'viem';

import {
  EvmMonitorAdapter,
  type EvmReceiptReader,
} from '../../src/adapters/evm-monitor.adapter.js';
import { money } from '../../src/domain/money.js';
import {
  ChainTransactionStatus,
  type ChainTransaction,
} from '../../src/types/index.js';

const FROM = '0x0000000000000000000000000000000000000001';
const TO = '0x0000000000000000000000000000000000000002';
const TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const expected: ChainTransaction = {
  id: 'chain-tx-1',
  accountId: 'account-1',
  initiatedBy: 'user-1',
  chain: 'eip155:8453',
  txHash: `0x${'a'.repeat(64)}`,
  logIndex: null,
  direction: 'out',
  fromAddress: FROM,
  toAddress: TO,
  tokenAddress: TOKEN,
  amount: money(1_250_000n, 6, 'USDC'),
  blockNumber: null,
  confirmations: 0,
  requiredConfirmations: 12,
  status: ChainTransactionStatus.Pending,
  railOrderId: null,
  failureReason: null,
  firstSeenAt: new Date(),
  confirmedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function receipt(options: {
  value?: bigint;
  to?: `0x${string}`;
  status?: 'success' | 'reverted';
} = {}): TransactionReceipt {
  const topics = encodeEventTopics({
    abi: erc20Abi,
    eventName: 'Transfer',
    args: { from: FROM, to: options.to ?? TO },
  });
  return {
    blockHash: `0x${'b'.repeat(64)}`,
    blockNumber: 100n,
    contractAddress: null,
    cumulativeGasUsed: 1n,
    effectiveGasPrice: 1n,
    from: FROM,
    gasUsed: 1n,
    logs: [{
      address: TOKEN,
      blockHash: `0x${'b'.repeat(64)}`,
      blockNumber: 100n,
      data: encodeAbiParameters([{ type: 'uint256' }], [options.value ?? 1_250_000n]),
      logIndex: 3,
      removed: false,
      topics,
      transactionHash: expected.txHash as `0x${string}`,
      transactionIndex: 0,
    }],
    logsBloom: `0x${'0'.repeat(512)}`,
    status: options.status ?? 'success',
    to: TOKEN,
    transactionHash: expected.txHash as `0x${string}`,
    transactionIndex: 0,
    type: 'eip1559',
  };
}

function adapter(result: TransactionReceipt | null, head = 111n): EvmMonitorAdapter {
  const reader: EvmReceiptReader = {
    getTransactionReceipt: async () => result,
    getBlockNumber: async () => head,
  };
  return new EvmMonitorAdapter(() => reader);
}

describe('EvmMonitorAdapter', () => {
  it('keeps an unseen transaction pending and retryable by the processor', async () => {
    await expect(adapter(null).observe(expected)).resolves.toEqual({
      state: 'pending',
      confirmations: 0,
      blockNumber: null,
      logIndex: null,
      reason: 'receipt_not_found',
    });
  });

  it('requires the configured confirmation threshold', async () => {
    const observation = await adapter(receipt(), 105n).observe(expected);
    expect(observation).toEqual({
      state: 'pending',
      confirmations: 6,
      blockNumber: 100,
      logIndex: 3,
      reason: 'confirmations_pending',
    });
  });

  it('confirms only the exact token/from/to/amount Transfer log', async () => {
    const observation = await adapter(receipt(), 111n).observe(expected);
    expect(observation).toEqual({
      state: 'confirmed',
      confirmations: 12,
      blockNumber: 100,
      logIndex: 3,
    });
  });

  it('rejects a receipt whose amount differs by one base unit', async () => {
    const observation = await adapter(receipt({ value: 1_250_001n }), 111n).observe(expected);
    expect(observation).toMatchObject({
      state: 'mismatch',
      reason: 'transfer_log_mismatch',
    });
  });

  it('treats an EVM revert as terminal', async () => {
    const observation = await adapter(receipt({ status: 'reverted' }), 111n).observe(expected);
    expect(observation).toMatchObject({
      state: 'reverted',
      reason: 'transaction_reverted',
    });
  });
});
