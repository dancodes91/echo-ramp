import { encodeAbiParameters, encodeEventTopics, getAddress, parseAbiItem } from 'viem';
import { describe, expect, it } from 'vitest';

import {
  applicationWillExecute,
  assertProposalDestination,
  assertSafeChain,
  assertSameBinding,
  assertTradeSigners,
  assertTreasurySigners,
  centsToTokenBase,
  chainMayStillExecute,
  classifyDeployment,
  countUniqueOwnerSignatures,
  describeAsset,
  erc20TransferCalldata,
  executionPosture,
  markInvalidated,
  normalizeOwners,
  readSafeExecutionEvent,
  reconcileProposal,
  saltNonceFor,
  settlementAfterInvalidation,
  statusAfterPreparingReplacement,
  storedSignatureFor,
  type ProposalBinding,
} from '../../src/domain/safe-escrow.js';
import { CHAIN_BASE, CHAIN_BASE_SEPOLIA, CHAIN_ETHEREUM, CHAIN_ETHEREUM_SEPOLIA } from '../../src/lib/chains.js';
import { ValidationError } from '../../src/errors/validation.error.js';

const OWNER_A = '0x0000000000000000000000000000000000000001';
const OWNER_B = '0x0000000000000000000000000000000000000002';
const OWNER_C = '0x0000000000000000000000000000000000000003';
const SAFE = '0x00000000000000000000000000000000000000aa';
const TOKEN = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
const RECIPIENT = '0x00000000000000000000000000000000000000bb';
const ORIGINAL = `0x${'11'.repeat(32)}` as const;
const OTHER = `0x${'22'.repeat(32)}` as const;

function binding(overrides: Partial<ProposalBinding> = {}): ProposalBinding {
  return {
    chainId: 11155111,
    safeAddress: SAFE,
    nonce: 4,
    tokenAddress: TOKEN,
    recipient: RECIPIENT,
    amountBase: 1_000_000n,
    safeTxHash: ORIGINAL,
    owners: [OWNER_A, OWNER_B],
    threshold: 2,
    ...overrides,
  };
}

describe('Safe chain and amount rules', () => {
  it('allows Ethereum Sepolia and refuses mainnet', () => {
    expect(() => assertSafeChain(CHAIN_ETHEREUM_SEPOLIA, CHAIN_ETHEREUM_SEPOLIA)).not.toThrow();
    expect(() => assertSafeChain(CHAIN_BASE_SEPOLIA, CHAIN_BASE_SEPOLIA)).not.toThrow();
    expect(() => assertSafeChain(CHAIN_ETHEREUM, CHAIN_ETHEREUM_SEPOLIA)).toThrow(ValidationError);
    expect(() => assertSafeChain(CHAIN_BASE, CHAIN_ETHEREUM_SEPOLIA)).toThrow(ValidationError);
    expect(() => assertSafeChain(CHAIN_BASE_SEPOLIA, CHAIN_ETHEREUM_SEPOLIA)).toThrow(/different chain/);
  });

  it('converts USD cents to token base units without floats', () => {
    expect(centsToTokenBase(1n, 6)).toBe(10_000n);
    expect(centsToTokenBase(4_650_000n, 6)).toBe(46_500_000_000n);
    expect(() => centsToTokenBase(-1n, 6)).toThrow(ValidationError);
    expect(() => centsToTokenBase(1n, 1)).toThrow(ValidationError);
  });

  it('rejects a repeated owner and enforces treasury and trade thresholds', () => {
    const repeated = getAddress(OWNER_A);
    expect(() => normalizeOwners([repeated, repeated])).toThrow(/two seats/);
    const owners = normalizeOwners([OWNER_B, OWNER_A]);
    expect(owners).toEqual([getAddress(OWNER_A), getAddress(OWNER_B)]);
    expect(() => assertTreasurySigners(owners, 1)).toThrow(/at least 2/);
    expect(() => assertTradeSigners(owners, 2)).toThrow(/exactly three/);
    expect(() => assertTradeSigners(normalizeOwners([OWNER_A, OWNER_B, OWNER_C]), 3)).toThrow(/2 of 3/);
    expect(() => assertTradeSigners(normalizeOwners([OWNER_A, OWNER_B, OWNER_C]), 2)).not.toThrow();
  });

  it('derives a stable salt from the internal id', () => {
    expect(saltNonceFor('safe-1')).toBe(saltNonceFor('safe-1'));
    expect(saltNonceFor('safe-1')).not.toBe(saltNonceFor('safe-2'));
  });
});

describe('Safe deployment', () => {
  it('does not treat a predicted address with no code as deployed', () => {
    const decision = classifyDeployment({
      codePresent: false,
      ownersMatch: false,
      thresholdMatch: false,
      receipt: 'none',
      confirmationsMet: false,
      submissionRecorded: false,
    });
    expect(decision).toEqual({ status: 'predicted', retry: 'submit' });
  });

  it('does not confirm deployment on a one-confirmation receipt and does not resend', () => {
    const decision = classifyDeployment({
      codePresent: true,
      ownersMatch: true,
      thresholdMatch: true,
      receipt: 'success',
      confirmationsMet: false,
      submissionRecorded: true,
    });
    expect(decision.status).not.toBe('deployed');
    expect(decision.retry).toBe('use_existing');
  });

  it('deploys only when code, owners, threshold, and confirmations all match', () => {
    expect(
      classifyDeployment({
        codePresent: true,
        ownersMatch: true,
        thresholdMatch: true,
        receipt: 'success',
        confirmationsMet: true,
        submissionRecorded: true,
      }),
    ).toEqual({ status: 'deployed', retry: 'use_existing' });
  });

  it('holds when existing code has different owners', () => {
    expect(
      classifyDeployment({
        codePresent: true,
        ownersMatch: false,
        thresholdMatch: true,
        receipt: 'success',
        confirmationsMet: true,
        submissionRecorded: true,
      }).retry,
    ).toBe('hold');
  });

  it('can resubmit after a reverted deployment that left no code', () => {
    expect(
      classifyDeployment({
        codePresent: false,
        ownersMatch: false,
        thresholdMatch: false,
        receipt: 'reverted',
        confirmationsMet: true,
        submissionRecorded: true,
      }),
    ).toEqual({ status: 'deployment_failed', retry: 'submit' });
  });
});

describe('Safe proposal reconciliation', () => {
  it('rejects a signature bound to a different nonce, recipient, or amount', () => {
    expect(() => assertSameBinding(binding(), binding({ nonce: 5 }))).toThrow(/nonce/);
    expect(() => assertSameBinding(binding(), binding({ recipient: OWNER_C }))).toThrow(/recipient/);
    expect(() => assertSameBinding(binding(), binding({ amountBase: 2n }))).toThrow(/amount/);
    expect(() => assertSameBinding(binding(), binding({ chainId: 84532 }))).toThrow(/chain/);
  });

  it('counts the same owner twice as one signature', () => {
    const first = getAddress(OWNER_A);
    const second = getAddress(OWNER_B);
    expect(countUniqueOwnerSignatures([first, first, second], [first, second])).toBe(2);
    expect(countUniqueOwnerSignatures([first, first], [first, second])).toBe(1);
  });

  it('pays funding, release, and refund only to the recorded Safe', () => {
    expect(() =>
      assertProposalDestination({ kind: 'funding', recipient: SAFE, tradeSafe: SAFE }),
    ).not.toThrow();
    expect(() =>
      assertProposalDestination({ kind: 'funding', recipient: RECIPIENT, tradeSafe: SAFE }),
    ).toThrow(/trade Safe/);
    expect(() =>
      assertProposalDestination({ kind: 'release', recipient: OWNER_A, exporterTreasury: OWNER_B }),
    ).toThrow(/exporter treasury/);
    expect(() =>
      assertProposalDestination({ kind: 'refund', recipient: OWNER_A, importerTreasury: OWNER_B }),
    ).toThrow(/importer treasury/);
    expect(erc20TransferCalldata(RECIPIENT, 10_000n).startsWith('0xa9059cbb')).toBe(true);
  });

  it('does not treat invalidation as an on-chain cancellation or a settlement change', () => {
    expect(markInvalidated('signed')).toBe('invalidated');
    expect(markInvalidated('confirmed')).toBe('confirmed');
    expect(applicationWillExecute('invalidated')).toBe(false);
    expect(chainMayStillExecute('invalidated')).toBe(true);
    expect(settlementAfterInvalidation('funded')).toBe('funded');
    expect(executionPosture('invalidated').executableOnChain).toBe(true);
    expect(executionPosture('invalidated').notice).toMatch(/not an on-chain cancellation/i);
    expect(storedSignatureFor('view', '0xview')).toBeNull();
    expect(storedSignatureFor('safe_tx', '0xsafe')).toBe('0xsafe');
  });

  it('does not mark a proposal replaced from a higher nonce alone', () => {
    const decision = reconcileProposal({
      currentStatus: 'signed',
      originalSafeTxHash: ORIGINAL,
      execution: { kind: 'unreadable' },
    });
    expect(decision.status).toBe('pending_reconciliation');
    expect(decision.status).not.toBe('replaced');
    expect(decision.settlesTrade).toBe(false);
    expect(decision.executableOnChain).toBe('unknown');
  });

  it('keeps an unreadable execution pending reconciliation', () => {
    const decision = reconcileProposal({
      currentStatus: 'invalidated',
      originalSafeTxHash: ORIGINAL,
      execution: { kind: 'unreadable' },
    });
    expect(decision.status).toBe('pending_reconciliation');
    expect(decision.settlesTrade).toBe(false);
  });

  it('confirms the original transfer only when the token log and confirmations match', () => {
    const confirmed = reconcileProposal({
      currentStatus: 'submitted',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: ORIGINAL,
        outcome: 'success',
        tokenLog: 'match',
        confirmationsMet: true,
      },
    });
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.settlesTrade).toBe(true);

    const shallow = reconcileProposal({
      currentStatus: 'submitted',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: ORIGINAL,
        outcome: 'success',
        tokenLog: 'match',
        confirmationsMet: false,
      },
    });
    expect(shallow.status).toBe('pending_reconciliation');
    expect(shallow.settlesTrade).toBe(false);
  });

  it('does not confirm a successful original execution whose token log does not match', () => {
    const decision = reconcileProposal({
      currentStatus: 'submitted',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: ORIGINAL,
        outcome: 'success',
        tokenLog: 'mismatch',
        confirmationsMet: true,
      },
    });
    expect(decision.status).toBe('pending_reconciliation');
    expect(decision.settlesTrade).toBe(false);
    expect(decision.executableOnChain).toBe('no');
  });

  it('marks a different successful transaction as replaced without settling unless the token log matches', () => {
    const unmatched = reconcileProposal({
      currentStatus: 'signed',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: OTHER,
        outcome: 'success',
        tokenLog: 'mismatch',
        confirmationsMet: true,
      },
    });
    expect(unmatched.status).toBe('replaced');
    expect(unmatched.settlesTrade).toBe(false);
    expect(unmatched.executableOnChain).toBe('no');

    const matched = reconcileProposal({
      currentStatus: 'signed',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: OTHER,
        outcome: 'success',
        tokenLog: 'match',
        confirmationsMet: true,
      },
    });
    expect(matched.status).toBe('replaced');
    expect(matched.settlesTrade).toBe(true);
  });

  it('recognizes a different failed transaction as nonce consumed and not executable', () => {
    const decision = reconcileProposal({
      currentStatus: 'signed',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: OTHER,
        outcome: 'failure',
        tokenLog: 'not_applicable',
        confirmationsMet: true,
      },
    });
    expect(decision.status).toBe('nonce_consumed');
    expect(decision.settlesTrade).toBe(false);
    expect(decision.executableOnChain).toBe('no');
    expect(applicationWillExecute(decision.status)).toBe(false);
    expect(chainMayStillExecute(decision.status)).toBe(false);
  });

  it('does not finalize that failed other transaction before the confirmation count', () => {
    const decision = reconcileProposal({
      currentStatus: 'signed',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: OTHER,
        outcome: 'failure',
        tokenLog: 'not_applicable',
        confirmationsMet: false,
      },
    });
    expect(decision.status).toBe('pending_reconciliation');
    expect(decision.executableOnChain).toBe('unknown');
  });

  it('marks the original proposal failed when its own execution fails', () => {
    const decision = reconcileProposal({
      currentStatus: 'submitted',
      originalSafeTxHash: ORIGINAL,
      execution: {
        kind: 'event',
        safeTxHash: ORIGINAL,
        outcome: 'failure',
        tokenLog: 'not_applicable',
        confirmationsMet: true,
      },
    });
    expect(decision.status).toBe('failed');
    expect(decision.settlesTrade).toBe(false);
    expect(decision.executableOnChain).toBe('no');
  });

  it('keeps the proposal executable when the outer transaction reverts', () => {
    const decision = reconcileProposal({
      currentStatus: 'submitted',
      originalSafeTxHash: ORIGINAL,
      execution: { kind: 'outer_reverted' },
    });
    expect(decision.status).toBe('submitted');
    expect(decision.executableOnChain).toBe('yes');
    expect(decision.settlesTrade).toBe(false);
  });

  it('does not change the original proposal when a replacement is only prepared', () => {
    expect(statusAfterPreparingReplacement('invalidated')).toBe('invalidated');
    expect(statusAfterPreparingReplacement('signed')).toBe('signed');
  });

  it('names USDC from the registry and does not invent an NDD address', () => {
    expect(describeAsset({ asset: 'USDC', contract: TOKEN, chain: CHAIN_ETHEREUM_SEPOLIA })).toMatchObject({
      displayCurrency: 'USD',
      asset: 'USDC',
      contract: TOKEN,
    });
    expect(describeAsset({ asset: 'NDD', contract: null, chain: CHAIN_ETHEREUM_SEPOLIA }).contract).toBeNull();
    expect(() => describeAsset({ asset: 'NDD', contract: TOKEN, chain: CHAIN_ETHEREUM_SEPOLIA })).toThrow(
      /not configured/,
    );
  });
});

describe('Safe execution events', () => {
  it('reads one ExecutionFailure and refuses an ambiguous receipt', () => {
    const event = parseAbiItem('event ExecutionFailure(bytes32 indexed txHash, uint256 payment)');
    const topics = encodeEventTopics({
      abi: [event],
      eventName: 'ExecutionFailure',
      args: { txHash: OTHER, payment: 0n },
    });
    const data = encodeAbiParameters([{ type: 'uint256' }], [0n]);
    const decoded = readSafeExecutionEvent(
      [{ address: SAFE, topics, data }],
      SAFE,
    );
    expect(decoded).toEqual({ safeTxHash: OTHER, outcome: 'failure' });
    expect(
      readSafeExecutionEvent(
        [
          { address: SAFE, topics, data },
          { address: SAFE, topics, data },
        ],
        SAFE,
      ),
    ).toBeNull();
  });
});
