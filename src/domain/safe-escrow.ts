/**
 * Safe rules that do not depend on a database or a provider SDK.
 *
 * `invalidated` is Rheza refusing to sign or execute. It does not cancel a
 * transaction on chain and it does not change a funding, release, or refund
 * outcome. A higher Safe nonce starts reconciliation; it does not by itself
 * mark a proposal replaced or nonce_consumed.
 */
import {
  decodeEventLog,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  keccak256,
  parseAbi,
  toBytes,
} from 'viem';

import { ValidationError } from '../errors/validation.error.js';
import {
  CHAIN_BASE_SEPOLIA,
  CHAIN_ETHEREUM_SEPOLIA,
  requireChain,
} from '../lib/chains.js';

export const SAFE_VERSION = '1.4.1';

const SAFE_TESTNETS = new Set<string>([CHAIN_ETHEREUM_SEPOLIA, CHAIN_BASE_SEPOLIA]);
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export const SAFE_EXECUTION_ABI = parseAbi([
  'event ExecutionSuccess(bytes32 indexed txHash, uint256 payment)',
  'event ExecutionFailure(bytes32 indexed txHash, uint256 payment)',
]);

export type SafeKind = 'treasury' | 'trade';
export type DeploymentStatus =
  | 'predicted'
  | 'deployment_pending'
  | 'deployed'
  | 'deployment_failed';
export type ProposalKind = 'funding' | 'release' | 'refund' | 'transfer' | 'nonce_replacement';
export type ProposalStatus =
  | 'proposed'
  | 'signed'
  | 'submitted'
  | 'confirmed'
  | 'failed'
  | 'invalidated'
  | 'replaced'
  | 'nonce_consumed'
  | 'pending_reconciliation';

export type DeploymentRetry = 'submit' | 'wait' | 'use_existing' | 'hold';

export interface DeploymentObservation {
  codePresent: boolean;
  ownersMatch: boolean;
  thresholdMatch: boolean;
  receipt: 'none' | 'pending' | 'success' | 'reverted' | 'unreadable';
  confirmationsMet: boolean;
  submissionRecorded: boolean;
}

export interface DeploymentDecision {
  status: DeploymentStatus;
  retry: DeploymentRetry;
}

export type ChainExecution =
  | { kind: 'nonce_unchanged' }
  | { kind: 'unreadable' }
  | { kind: 'outer_reverted' }
  | {
      kind: 'event';
      safeTxHash: string;
      outcome: 'success' | 'failure';
      tokenLog: 'match' | 'mismatch' | 'unreadable' | 'not_applicable';
      confirmationsMet: boolean;
      txHash?: string | null;
      logIndex?: number | null;
    };

export interface Reconciliation {
  status: ProposalStatus;
  settlesTrade: boolean;
  executableOnChain: 'yes' | 'no' | 'unknown';
  reason: string;
}

export interface SafeTxData {
  to: string;
  value: string;
  data: string;
  operation: 0 | 1;
  safeTxGas: string;
  baseGas: string;
  gasPrice: string;
  gasToken: string;
  refundReceiver: string;
  nonce: number;
}

export interface ProposalBinding {
  chainId: number;
  safeAddress: string;
  nonce: number;
  tokenAddress: string;
  recipient: string;
  amountBase: bigint;
  safeTxHash: string;
  owners: readonly string[];
  threshold: number;
}

export interface AssetIdentity {
  displayCurrency: 'USD';
  asset: 'USDC' | 'NDD';
  contract: string | null;
  chain: string;
}

export type TradeSettlement = 'unfunded' | 'funded' | 'released' | 'refunded' | 'failed';

function checksum(value: string, label: string): `0x${string}` {
  if (!isAddress(value)) {
    throw new ValidationError(`${label} is not an EVM address`);
  }
  const address = getAddress(value);
  if (address.toLowerCase() === ZERO_ADDRESS) {
    throw new ValidationError(`${label} cannot be the zero address`);
  }
  return address;
}

export function assertSafeChain(requested: string, selected: string): void {
  const selectedChain = requireChain(selected);
  if (!selectedChain.isTestnet || !SAFE_TESTNETS.has(selectedChain.caip2)) {
    throw new ValidationError('Safe mainnet transactions are disabled', {
      chain: selected,
    });
  }
  const requestedChain = requireChain(requested);
  if (
    !requestedChain.isTestnet ||
    requestedChain.evmChainId === 1 ||
    requestedChain.evmChainId === 8453 ||
    !SAFE_TESTNETS.has(requestedChain.caip2)
  ) {
    throw new ValidationError('Safe mainnet transactions are disabled', {
      chain: requested,
    });
  }
  if (requestedChain.caip2 !== selectedChain.caip2) {
    throw new ValidationError('Safe operation is on a different chain from the selected Safe chain', {
      chain: requested,
      selected,
    });
  }
}

export function centsToTokenBase(amountCents: bigint, decimals: number): bigint {
  if (amountCents < 0n) {
    throw new ValidationError('Amount must be zero or greater');
  }
  if (!Number.isInteger(decimals) || decimals < 2 || decimals > 36) {
    throw new ValidationError('Token decimals cannot represent USD cents exactly');
  }
  return amountCents * 10n ** BigInt(decimals - 2);
}

export function normalizeOwners(owners: readonly string[]): string[] {
  if (owners.length > 20) {
    throw new ValidationError('A Safe cannot list more than 20 owners');
  }
  const checksummed = owners.map((owner) => checksum(owner, 'Owner'));
  const unique = new Set(checksummed.map((owner) => owner.toLowerCase()));
  if (unique.size !== checksummed.length) {
    throw new ValidationError('The same owner cannot fill two seats');
  }
  return [...checksummed].sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
}

export function assertTreasurySigners(owners: readonly string[], threshold: number): void {
  if (owners.length < 2) {
    throw new ValidationError('A treasury Safe needs at least two owners');
  }
  if (!Number.isInteger(threshold) || threshold < 2 || threshold > owners.length) {
    throw new ValidationError('Treasury threshold must be at least 2 and no higher than the owner count');
  }
}

export function assertTradeSigners(owners: readonly string[], threshold: number): void {
  if (owners.length !== 3) {
    throw new ValidationError('A trade Safe needs exactly three owners');
  }
  if (threshold !== 2) {
    throw new ValidationError('A trade Safe threshold is 2 of 3');
  }
}

export function saltNonceFor(internalId: string): string {
  if (internalId.trim().length === 0) {
    throw new ValidationError('Safe salt needs an internal id');
  }
  return BigInt(keccak256(toBytes(internalId))).toString(10);
}

export function sameOwnerSet(left: readonly string[], right: readonly string[]): boolean {
  const normalizedLeft = new Set(left.map((owner) => getAddress(owner).toLowerCase()));
  const normalizedRight = new Set(right.map((owner) => getAddress(owner).toLowerCase()));
  if (normalizedLeft.size !== normalizedRight.size) {
    return false;
  }
  for (const owner of normalizedLeft) {
    if (!normalizedRight.has(owner)) {
      return false;
    }
  }
  return true;
}

/**
 * A predicted address is not deployed. Matching code with too few
 * confirmations is not deployed either, and it must not be deployed again.
 */
export function classifyDeployment(observation: DeploymentObservation): DeploymentDecision {
  if (observation.codePresent) {
    if (!observation.ownersMatch || !observation.thresholdMatch) {
      return { status: 'deployment_failed', retry: 'hold' };
    }
    if (observation.receipt === 'success' && observation.confirmationsMet) {
      return { status: 'deployed', retry: 'use_existing' };
    }
    return { status: 'deployment_pending', retry: 'use_existing' };
  }
  if (observation.receipt === 'reverted') {
    return { status: 'deployment_failed', retry: 'submit' };
  }
  if (observation.receipt === 'none' && !observation.submissionRecorded) {
    return { status: 'predicted', retry: 'submit' };
  }
  return { status: 'deployment_pending', retry: 'wait' };
}

export function erc20TransferCalldata(recipient: string, amountBase: bigint): `0x${string}` {
  if (amountBase <= 0n) {
    throw new ValidationError('Transfer amount must be greater than zero');
  }
  return encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [checksum(recipient, 'Recipient'), amountBase],
  });
}

export function safeCallData(input: {
  to: string;
  data: `0x${string}`;
  nonce: number;
  allowZeroAddress?: boolean;
}): SafeTxData {
  if (!Number.isInteger(input.nonce) || input.nonce < 0) {
    throw new ValidationError('Safe nonce must be a non-negative integer');
  }
  const to = input.allowZeroAddress ? getAddress(input.to) : checksum(input.to, 'Safe transaction target');
  return {
    to,
    value: '0',
    data: input.data,
    operation: 0,
    safeTxGas: '0',
    baseGas: '0',
    gasPrice: '0',
    gasToken: getAddress(ZERO_ADDRESS),
    refundReceiver: getAddress(ZERO_ADDRESS),
    nonce: input.nonce,
  };
}

export function assertProposalDestination(input: {
  kind: ProposalKind;
  recipient: string;
  tradeSafe?: string;
  importerTreasury?: string;
  exporterTreasury?: string;
}): void {
  const recipient = checksum(input.recipient, 'Recipient');
  if (input.kind === 'transfer' || input.kind === 'nonce_replacement') {
    return;
  }
  if (input.kind === 'funding') {
    if (!input.tradeSafe || checksum(input.tradeSafe, 'Trade Safe') !== recipient) {
      throw new ValidationError('Funding is paid only to the trade Safe');
    }
    return;
  }
  if (input.kind === 'release') {
    if (!input.exporterTreasury || checksum(input.exporterTreasury, 'Exporter treasury') !== recipient) {
      throw new ValidationError('A release is paid only to the exporter treasury');
    }
    return;
  }
  if (!input.importerTreasury || checksum(input.importerTreasury, 'Importer treasury') !== recipient) {
    throw new ValidationError('A refund is paid only to the importer treasury');
  }
}

export function assertSameBinding(stored: ProposalBinding, presented: ProposalBinding): void {
  const mismatches: string[] = [];
  if (stored.chainId !== presented.chainId) mismatches.push('chain');
  if (getAddress(stored.safeAddress) !== getAddress(presented.safeAddress)) mismatches.push('safe');
  if (stored.nonce !== presented.nonce) mismatches.push('nonce');
  if (getAddress(stored.tokenAddress) !== getAddress(presented.tokenAddress)) mismatches.push('token');
  if (getAddress(stored.recipient) !== getAddress(presented.recipient)) mismatches.push('recipient');
  if (stored.amountBase !== presented.amountBase) mismatches.push('amount');
  if (stored.safeTxHash.toLowerCase() !== presented.safeTxHash.toLowerCase()) mismatches.push('safe_tx_hash');
  if (stored.threshold !== presented.threshold) mismatches.push('threshold');
  if (!sameOwnerSet(stored.owners, presented.owners)) mismatches.push('owners');
  if (mismatches.length > 0) {
    throw new ValidationError(`Signature is not bound to this Safe transaction: ${mismatches.join(', ')}`, {
      fields: mismatches,
    });
  }
}

export function countUniqueOwnerSignatures(
  recovered: readonly string[],
  owners: readonly string[],
): number {
  const ownerSet = new Set(owners.map((owner) => getAddress(owner).toLowerCase()));
  const seen = new Set<string>();
  for (const address of recovered) {
    const key = getAddress(address).toLowerCase();
    if (ownerSet.has(key)) {
      seen.add(key);
    }
  }
  return seen.size;
}

export function applicationWillExecute(status: ProposalStatus): boolean {
  return status === 'proposed' || status === 'signed' || status === 'submitted';
}

export function chainMayStillExecute(status: ProposalStatus): boolean {
  return applicationWillExecute(status) || status === 'invalidated';
}

export function markInvalidated(status: ProposalStatus): ProposalStatus {
  if (
    status === 'confirmed' ||
    status === 'failed' ||
    status === 'replaced' ||
    status === 'nonce_consumed' ||
    status === 'pending_reconciliation'
  ) {
    return status;
  }
  return 'invalidated';
}

/** Invalidating a proposal never changes the trade's settlement status. */
export function settlementAfterInvalidation(settlement: TradeSettlement): TradeSettlement {
  return settlement;
}

/**
 * Preparing or submitting a same-nonce replacement is not a cancellation.
 * The original proposal stays as it is until reconciliation.
 */
export function statusAfterPreparingReplacement(original: ProposalStatus): ProposalStatus {
  return original;
}

export function assertViewerControlsAddress(recovered: string, registered: string): void {
  if (getAddress(recovered) !== getAddress(registered)) {
    throw new ValidationError('The viewing signature does not match the registered signer address');
  }
}

export function storedSignatureFor(purpose: 'view' | 'safe_tx', signature: string): string | null {
  return purpose === 'safe_tx' ? signature : null;
}

export function describeAsset(input: {
  asset: 'USDC' | 'NDD';
  contract: string | null;
  chain: string;
}): AssetIdentity {
  if (input.asset === 'USDC') {
    if (!input.contract || !isAddress(input.contract)) {
      throw new ValidationError('USDC requires the registry contract address');
    }
    return {
      displayCurrency: 'USD',
      asset: 'USDC',
      contract: getAddress(input.contract),
      chain: input.chain,
    };
  }
  if (input.contract !== null) {
    throw new ValidationError('An NDD contract address is not configured');
  }
  return {
    displayCurrency: 'USD',
    asset: 'NDD',
    contract: null,
    chain: input.chain,
  };
}

export function reconcileProposal(input: {
  currentStatus: ProposalStatus;
  originalSafeTxHash: string;
  execution: ChainExecution;
}): Reconciliation {
  const execution = input.execution;
  if (execution.kind === 'nonce_unchanged') {
    return {
      status: input.currentStatus,
      settlesTrade: false,
      executableOnChain: chainMayStillExecute(input.currentStatus)
        ? 'yes'
        : input.currentStatus === 'pending_reconciliation'
          ? 'unknown'
          : 'no',
      reason: 'nonce_unchanged',
    };
  }
  if (execution.kind === 'unreadable') {
    return {
      status: 'pending_reconciliation',
      settlesTrade: false,
      executableOnChain: 'unknown',
      reason: 'execution_unreadable',
    };
  }
  if (execution.kind === 'outer_reverted') {
    return {
      status: input.currentStatus,
      settlesTrade: false,
      executableOnChain: chainMayStillExecute(input.currentStatus) ? 'yes' : 'no',
      reason: 'outer_transaction_reverted',
    };
  }
  if (!execution.confirmationsMet) {
    return {
      status: 'pending_reconciliation',
      settlesTrade: false,
      executableOnChain: 'unknown',
      reason: 'confirmations_pending',
    };
  }

  const same = execution.safeTxHash.toLowerCase() === input.originalSafeTxHash.toLowerCase();
  if (execution.outcome === 'failure' && same) {
    return {
      status: 'failed',
      settlesTrade: false,
      executableOnChain: 'no',
      reason: 'original_execution_failed',
    };
  }
  if (execution.outcome === 'failure' && !same) {
    return {
      status: 'nonce_consumed',
      settlesTrade: false,
      executableOnChain: 'no',
      reason: 'different_transaction_execution_failed',
    };
  }
  if (same && execution.tokenLog === 'match') {
    return {
      status: 'confirmed',
      settlesTrade: input.currentStatus !== 'confirmed',
      executableOnChain: 'no',
      reason: 'original_transfer_confirmed',
    };
  }
  if (same && execution.tokenLog === 'not_applicable') {
    return {
      status: 'confirmed',
      settlesTrade: false,
      executableOnChain: 'no',
      reason: 'original_execution_succeeded',
    };
  }
  if (same && execution.tokenLog === 'mismatch') {
    return {
      status: 'pending_reconciliation',
      settlesTrade: false,
      executableOnChain: 'no',
      reason: 'transfer_log_mismatch',
    };
  }
  if (same) {
    return {
      status: 'pending_reconciliation',
      settlesTrade: false,
      executableOnChain: 'no',
      reason: 'token_log_unreadable',
    };
  }
  if (execution.tokenLog === 'match') {
    return {
      status: 'replaced',
      settlesTrade: true,
      executableOnChain: 'no',
      reason: 'different_transaction_matches_terms',
    };
  }
  return {
    status: 'replaced',
    settlesTrade: false,
    executableOnChain: 'no',
    reason: 'different_transaction_consumed_nonce',
  };
}

export function executionPosture(status: ProposalStatus): {
  rhezaWillExecute: boolean;
  executableOnChain: boolean | null;
  notice: string | null;
} {
  if (status === 'invalidated') {
    return {
      rhezaWillExecute: false,
      executableOnChain: true,
      notice:
        'Rheza will not sign or execute this proposal. That is not an on-chain cancellation. The signatures remain valid, and an owner can still execute this transaction until the nonce is consumed.',
    };
  }
  if (status === 'pending_reconciliation') {
    return {
      rhezaWillExecute: false,
      executableOnChain: null,
      notice:
        'The Safe nonce moved, and Rheza could not yet determine the transaction that consumed it. This proposal is not confirmed, failed, or replaced.',
    };
  }
  if (status === 'nonce_consumed') {
    return {
      rhezaWillExecute: false,
      executableOnChain: false,
      notice:
        'A different Safe transaction used this nonce and its execution failed. This proposal can no longer be executed. The trade is not settled.',
    };
  }
  if (status === 'replaced') {
    return {
      rhezaWillExecute: false,
      executableOnChain: false,
      notice: 'A different Safe transaction used this nonce. This proposal can no longer be executed.',
    };
  }
  if (status === 'failed') {
    return {
      rhezaWillExecute: false,
      executableOnChain: false,
      notice: 'This proposal executed and failed, or the token transfer did not match. The nonce was consumed.',
    };
  }
  if (status === 'confirmed') {
    return {
      rhezaWillExecute: false,
      executableOnChain: false,
      notice: null,
    };
  }
  return {
    rhezaWillExecute: true,
    executableOnChain: true,
    notice: null,
  };
}

export interface SafeExecutionEvent {
  safeTxHash: string;
  outcome: 'success' | 'failure';
}

export function readSafeExecutionEvent(
  logs: readonly { address: string; topics: readonly `0x${string}`[]; data: `0x${string}` }[],
  safeAddress: string,
): SafeExecutionEvent | null {
  const safe = getAddress(safeAddress);
  const found: SafeExecutionEvent[] = [];
  for (const log of logs) {
    if (!isAddress(log.address) || getAddress(log.address) !== safe || log.topics.length === 0) {
      continue;
    }
    try {
      const decoded = decodeEventLog({
        abi: SAFE_EXECUTION_ABI,
        data: log.data,
        topics: [...log.topics] as [`0x${string}`, ...`0x${string}`[]],
      });
      if (decoded.eventName !== 'ExecutionSuccess' && decoded.eventName !== 'ExecutionFailure') {
        continue;
      }
      found.push({
        safeTxHash: decoded.args.txHash,
        outcome: decoded.eventName === 'ExecutionSuccess' ? 'success' : 'failure',
      });
    } catch {
      // A Safe log that is not an execution event does not decide the nonce.
    }
  }
  if (found.length !== 1) {
    return null;
  }
  return found[0];
}
