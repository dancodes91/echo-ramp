import type { ProposalKind, SafeTxData } from '../../domain/safe-escrow.js';

export interface SafeContractCall {
  to: string;
  data: string;
  value: string;
  chainId: number;
}

export interface PreparedSafeTransaction {
  safeTxHash: string;
  typedData: {
    domain: { chainId: number; verifyingContract: string };
    types: { SafeTx: { name: string; type: string }[] };
    primaryType: 'SafeTx';
    message: {
      to: string;
      value: string;
      data: string;
      operation: number;
      safeTxGas: string;
      baseGas: string;
      gasPrice: string;
      gasToken: string;
      refundReceiver: string;
      nonce: number;
    };
  };
  safeTx: SafeTxData;
}

export interface SafeAccountSnapshot {
  codePresent: boolean;
  owners: string[];
  threshold: number | null;
  nonce: number | null;
}

export interface SafeReceiptLog {
  address: string;
  topics: `0x${string}`[];
  data: `0x${string}`;
}

export interface SafeReceiptSnapshot {
  state: 'missing' | 'success' | 'reverted' | 'unreadable';
  confirmations: number;
  logs: SafeReceiptLog[];
}

export interface SafePublishInput {
  chain: string;
  safeAddress: string;
  safeTx: SafeTxData;
  safeTxHash: string;
  senderAddress: string;
  senderSignature: string;
  confirmOnly: boolean;
}

/**
 * Provider boundary for Safe. The server never holds a signing key.
 * Deployment and execution are returned as calldata for the caller's wallet.
 */
export interface SafeEscrowProvider {
  predictAddress(input: {
    chain: string;
    owners: readonly string[];
    threshold: number;
    saltNonce: string;
  }): Promise<string>;
  deploymentCall(input: {
    chain: string;
    owners: readonly string[];
    threshold: number;
    saltNonce: string;
  }): Promise<SafeContractCall>;
  prepare(input: { chain: string; safeAddress: string; safeTx: SafeTxData }): Promise<PreparedSafeTransaction>;
  recoverSigner(prepared: PreparedSafeTransaction, signature: string): Promise<string>;
  executionCall(input: {
    chain: string;
    safeAddress: string;
    safeTx: SafeTxData;
    signatures: readonly { signer: string; signature: string }[];
  }): Promise<SafeContractCall>;
  publish(input: SafePublishInput): Promise<void>;
  readAccount(chain: string, safeAddress: string): Promise<SafeAccountSnapshot>;
  readReceipt(chain: string, txHash: string): Promise<SafeReceiptSnapshot>;
}

export type SafeProposalToken = {
  kind: ProposalKind;
  symbol: 'USDC';
  address: string;
  decimals: number;
};
