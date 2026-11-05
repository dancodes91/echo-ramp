/**
 * Safe Protocol Kit and API Kit adapter.
 *
 * Protocol Kit predicts the address, builds the EIP-712 hash, and encodes
 * deployment and execution. API Kit publishes only when SAFE_TX_SERVICE_API_KEY
 * is set. Neither kit is given a server private key.
 */
import {
  EthSafeSignature,
  EthSafeTransaction,
  calculateSafeTransactionHash,
  generateTypedData,
} from '@safe-global/protocol-kit';
import { OperationType, type SafeTransactionData } from '@safe-global/types-kit';
import {
  createPublicClient,
  getAddress,
  http,
  isAddress,
  isHex,
  parseAbi,
  recoverTypedDataAddress,
  type Address,
  type Hash,
  type Hex,
} from 'viem';

import {
  SAFE_VERSION,
  assertSafeChain,
  type SafeTxData,
} from '../../domain/safe-escrow.js';
import { AppError } from '../../errors/app.error.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { ValidationError } from '../../errors/validation.error.js';
import { config } from '../../config/index.js';
import { hasRpcUrl, requireChain, requireRpcUrl, toViemChain } from '../../lib/chains.js';
import { logger } from '../../lib/logger.js';
import type {
  PreparedSafeTransaction,
  SafeAccountSnapshot,
  SafeContractCall,
  SafeEscrowProvider,
  SafePublishInput,
  SafeReceiptSnapshot,
} from './safe.provider.js';

const log = logger.child({ name: 'safe' });

const SAFE_READ_ABI = parseAbi([
  'function getOwners() view returns (address[])',
  'function getThreshold() view returns (uint256)',
  'function nonce() view returns (uint256)',
]);

function providerFailure(fallback: string): AppError {
  log.warn({ fallback }, 'Safe provider request failed');
  return new AppError('safe_provider_error', fallback, 502);
}

function assertConfiguredChain(chain: string): void {
  assertSafeChain(chain, config.SAFE_CHAIN);
  if (!hasRpcUrl(chain)) {
    const definition = requireChain(chain);
    throw new ConfigurationError(`${definition.name} has no RPC URL configured for Safe`, {
      chain: definition.caip2,
    });
  }
}

async function publicClient(chain: string) {
  assertConfiguredChain(chain);
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(requireRpcUrl(chain)),
  });
  let reported: number;
  try {
    reported = await client.getChainId();
  } catch {
    throw providerFailure('Safe chain id request failed');
  }
  if (reported !== requireChain(chain).evmChainId) {
    throw new ConfigurationError('The Safe RPC returned a different chain id than SAFE_CHAIN', {
      chain,
    });
  }
  return client;
}

function asSafeTx(data: SafeTxData): SafeTransactionData {
  return {
    to: data.to,
    value: data.value,
    data: data.data,
    operation: data.operation === 1 ? OperationType.DelegateCall : OperationType.Call,
    safeTxGas: data.safeTxGas,
    baseGas: data.baseGas,
    gasPrice: data.gasPrice,
    gasToken: data.gasToken,
    refundReceiver: data.refundReceiver,
    nonce: data.nonce,
  };
}

function typedPayload(
  safeAddress: string,
  chainId: number,
  data: SafeTransactionData,
): PreparedSafeTransaction['typedData'] {
  const typed = generateTypedData({
    safeAddress,
    safeVersion: SAFE_VERSION,
    chainId: BigInt(chainId),
    data,
  });
  if (typed.primaryType !== 'SafeTx') {
    throw new AppError('safe_provider_error', 'Safe typed data was not a transaction', 500);
  }
  return {
    domain: {
      chainId,
      verifyingContract: getAddress(typed.domain.verifyingContract),
    },
    types: {
      SafeTx: typed.types.SafeTx.map((field) => ({ name: field.name, type: field.type })),
    },
    primaryType: 'SafeTx',
    message: {
      to: typed.message.to,
      value: typed.message.value,
      data: typed.message.data,
      operation: Number(typed.message.operation),
      safeTxGas: typed.message.safeTxGas,
      baseGas: typed.message.baseGas,
      gasPrice: typed.message.gasPrice,
      gasToken: typed.message.gasToken,
      refundReceiver: typed.message.refundReceiver,
      nonce: Number(typed.message.nonce),
    },
  };
}

interface OpenedSafe {
  getAddress(): Promise<string>;
  getChainId(): Promise<bigint>;
  createSafeDeploymentTransaction(): Promise<{ to: string; data: string; value?: string }>;
  getEncodedTransaction(transaction: EthSafeTransaction): Promise<string>;
}

async function openSafe(options: {
  provider: string;
  safeAddress?: string;
  predictedSafe?: {
    safeAccountConfig: { owners: string[]; threshold: number };
    safeDeploymentConfig: { saltNonce?: string; safeVersion: '1.4.1' };
  };
}): Promise<OpenedSafe> {
  const kit = await import('@safe-global/protocol-kit');
  const library = kit.default as unknown as { init(config: typeof options): Promise<OpenedSafe> };
  return library.init(options);
}

async function connectedSafe(input: {
  chain: string;
  safeAddress?: string;
  owners?: readonly string[];
  threshold?: number;
  saltNonce?: string;
}): Promise<OpenedSafe> {
  assertConfiguredChain(input.chain);
  try {
    if (input.safeAddress) {
      return await openSafe({
        provider: requireRpcUrl(input.chain),
        safeAddress: getAddress(input.safeAddress),
      });
    }
    return await openSafe({
      provider: requireRpcUrl(input.chain),
      predictedSafe: {
        safeAccountConfig: {
          owners: [...(input.owners ?? [])],
          threshold: input.threshold ?? 0,
        },
        safeDeploymentConfig: {
          saltNonce: input.saltNonce,
          safeVersion: '1.4.1',
        },
      },
    });
  } catch (error) {
    if (error instanceof AppError || error instanceof ConfigurationError) {
      throw error;
    }
    throw providerFailure('Safe Protocol Kit could not open this chain');
  }
}

async function assertKitChain(protocol: OpenedSafe, chain: string): Promise<void> {
  let reported: bigint;
  try {
    reported = await protocol.getChainId();
  } catch {
    throw providerFailure('Safe Protocol Kit could not read the chain id');
  }
  if (reported !== BigInt(requireChain(chain).evmChainId)) {
    throw new ConfigurationError('Safe Protocol Kit reported a different chain id than SAFE_CHAIN', {
      chain,
    });
  }
}

function callFor(chain: string, to: string, data: string, value: string): SafeContractCall {
  return {
    to: getAddress(to),
    data,
    value,
    chainId: requireChain(chain).evmChainId,
  };
}

function numeric(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError('safe_provider_error', `${label} exceeds a safe integer`, 502);
  }
  return Number(value);
}

export class SafeProtocolAdapter implements SafeEscrowProvider {
  async predictAddress(input: {
    chain: string;
    owners: readonly string[];
    threshold: number;
    saltNonce: string;
  }): Promise<string> {
    const protocol = await connectedSafe(input);
    await assertKitChain(protocol, input.chain);
    try {
      return getAddress(await protocol.getAddress());
    } catch {
      throw providerFailure('Safe address prediction failed');
    }
  }

  async deploymentCall(input: {
    chain: string;
    owners: readonly string[];
    threshold: number;
    saltNonce: string;
  }): Promise<SafeContractCall> {
    const protocol = await connectedSafe(input);
    await assertKitChain(protocol, input.chain);
    try {
      const transaction = await protocol.createSafeDeploymentTransaction();
      return callFor(input.chain, transaction.to, transaction.data, transaction.value || '0');
    } catch {
      throw providerFailure('Safe deployment transaction could not be encoded');
    }
  }

  async prepare(input: { chain: string; safeAddress: string; safeTx: SafeTxData }): Promise<PreparedSafeTransaction> {
    assertSafeChain(input.chain, config.SAFE_CHAIN);
    const chainId = requireChain(input.chain).evmChainId;
    const safeAddress = getAddress(input.safeAddress);
    const data = asSafeTx(input.safeTx);
    try {
      const safeTxHash = calculateSafeTransactionHash(safeAddress, data, SAFE_VERSION, BigInt(chainId));
      return {
        safeTxHash,
        typedData: typedPayload(safeAddress, chainId, data),
        safeTx: input.safeTx,
      };
    } catch (error) {
      if (error instanceof AppError || error instanceof ConfigurationError) {
        throw error;
      }
      throw providerFailure('Safe transaction hash could not be calculated');
    }
  }

  async recoverSigner(prepared: PreparedSafeTransaction, signature: string): Promise<string> {
    if (!isHex(signature) || signature.length !== 132) {
      throw new ValidationError('Safe signature must be a 65-byte hex string');
    }
    try {
      return await recoverTypedDataAddress({
        domain: {
          chainId: prepared.typedData.domain.chainId,
          verifyingContract: prepared.typedData.domain.verifyingContract as Address,
        },
        types: prepared.typedData.types,
        primaryType: 'SafeTx',
        message: prepared.typedData.message,
        signature: signature as Hex,
      });
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      throw new ValidationError('Safe signature could not be recovered');
    }
  }

  async executionCall(input: {
    chain: string;
    safeAddress: string;
    safeTx: SafeTxData;
    signatures: readonly { signer: string; signature: string }[];
  }): Promise<SafeContractCall> {
    const protocol = await connectedSafe({ chain: input.chain, safeAddress: input.safeAddress });
    await assertKitChain(protocol, input.chain);
    try {
      const transaction = new EthSafeTransaction(asSafeTx(input.safeTx));
      for (const signature of input.signatures) {
        transaction.addSignature(new EthSafeSignature(getAddress(signature.signer), signature.signature));
      }
      const data = await protocol.getEncodedTransaction(transaction);
      return callFor(input.chain, input.safeAddress, data, '0');
    } catch (error) {
      if (error instanceof AppError || error instanceof ConfigurationError) {
        throw error;
      }
      throw providerFailure('Safe execution transaction could not be encoded');
    }
  }

  async publish(input: SafePublishInput): Promise<void> {
    assertSafeChain(input.chain, config.SAFE_CHAIN);
    if (!config.SAFE_TX_SERVICE_API_KEY) {
      throw new ConfigurationError(
        'SAFE_TX_SERVICE_API_KEY is not set. Rheza will not publish to another transaction service.',
      );
    }
    try {
      const kit = await import('@safe-global/api-kit');
      const ApiKit = kit.default as unknown as new (options: { chainId: bigint; apiKey: string }) => {
        confirmTransaction(safeTxHash: string, signature: string): Promise<unknown>;
        proposeTransaction(proposal: {
          safeAddress: string;
          safeTransactionData: SafeTransactionData;
          safeTxHash: string;
          senderAddress: string;
          senderSignature: string;
          origin: string;
        }): Promise<void>;
      };
      const api = new ApiKit({
        chainId: BigInt(requireChain(input.chain).evmChainId),
        apiKey: config.SAFE_TX_SERVICE_API_KEY,
      });
      if (input.confirmOnly) {
        await api.confirmTransaction(input.safeTxHash, input.senderSignature);
        return;
      }
      await api.proposeTransaction({
        safeAddress: getAddress(input.safeAddress),
        safeTransactionData: asSafeTx(input.safeTx),
        safeTxHash: input.safeTxHash,
        senderAddress: getAddress(input.senderAddress),
        senderSignature: input.senderSignature,
        origin: 'Rheza',
      });
    } catch (error) {
      if (error instanceof AppError || error instanceof ConfigurationError) {
        throw error;
      }
      throw providerFailure('Safe Transaction Service request failed');
    }
  }

  async readAccount(chain: string, safeAddress: string): Promise<SafeAccountSnapshot> {
    const client = await publicClient(chain);
    const address = getAddress(safeAddress);
    let code: Hex | undefined;
    try {
      code = await client.getCode({ address });
    } catch {
      throw providerFailure('Safe contract code could not be read');
    }
    if (!code || code === '0x') {
      return { codePresent: false, owners: [], threshold: null, nonce: null };
    }
    try {
      const [owners, threshold, nonce] = await Promise.all([
        client.readContract({ address, abi: SAFE_READ_ABI, functionName: 'getOwners' }),
        client.readContract({ address, abi: SAFE_READ_ABI, functionName: 'getThreshold' }),
        client.readContract({ address, abi: SAFE_READ_ABI, functionName: 'nonce' }),
      ]);
      return {
        codePresent: true,
        owners: owners.filter((owner) => isAddress(owner)).map((owner) => getAddress(owner)),
        threshold: numeric(threshold, 'Safe threshold'),
        nonce: numeric(nonce, 'Safe nonce'),
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw providerFailure('Safe owners and nonce could not be read');
    }
  }

  async readReceipt(chain: string, txHash: string): Promise<SafeReceiptSnapshot> {
    if (!isHex(txHash) || txHash.length !== 66) {
      return { state: 'unreadable', confirmations: 0, logs: [] };
    }
    const client = await publicClient(chain);
    let receipt: Awaited<ReturnType<typeof client.getTransactionReceipt>> | null;
    try {
      receipt = await client.getTransactionReceipt({ hash: txHash as Hash });
    } catch (error) {
      if (error instanceof Error && /not found/i.test(error.name)) {
        return { state: 'missing', confirmations: 0, logs: [] };
      }
      throw providerFailure('Safe receipt request failed');
    }
    let head: bigint;
    try {
      head = await client.getBlockNumber();
    } catch {
      throw providerFailure('Safe block number request failed');
    }
    const confirmations =
      head < receipt.blockNumber ? 0 : numeric(head - receipt.blockNumber + 1n, 'Safe confirmations');
    const logs = [];
    for (const entry of receipt.logs) {
      if (!isHex(entry.data)) {
        return { state: 'unreadable', confirmations, logs: [] };
      }
      const topics: `0x${string}`[] = [];
      for (const topic of entry.topics) {
        if (!isHex(topic)) {
          return { state: 'unreadable', confirmations, logs: [] };
        }
        topics.push(topic);
      }
      logs.push({ address: entry.address, topics, data: entry.data });
    }
    return {
      state: receipt.status === 'reverted' ? 'reverted' : 'success',
      confirmations,
      logs,
    };
  }
}

export const safeProtocolAdapter = new SafeProtocolAdapter();
