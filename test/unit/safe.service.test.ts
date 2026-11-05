import { encodeAbiParameters, encodeEventTopics, getAddress, parseAbiItem } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

import type { SafeEscrowProvider, SafeReceiptSnapshot } from '../../src/adapters/safe/safe.provider.js';
import type { SafeProposalRecord, SafeRecord, SafesRepository } from '../../src/db/repositories/safes.repo.js';
import { safeCallData } from '../../src/domain/safe-escrow.js';
import { ValidationError } from '../../src/errors/validation.error.js';
import { createSafeService } from '../../src/services/safe.service.js';

const CHAIN = 'eip155:11155111';
const SAFE_ADDRESS = '0x00000000000000000000000000000000000000aa';
const OWNER_A = '0x0000000000000000000000000000000000000001';
const OWNER_B = '0x0000000000000000000000000000000000000002';
const ORIGINAL = `0x${'11'.repeat(32)}`;
const OTHER = `0x${'22'.repeat(32)}` as const;
const TX_HASH = `0x${'ab'.repeat(32)}`;

function safeRecord(): SafeRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'treasury',
    accountId: '22222222-2222-4222-8222-222222222222',
    chain: CHAIN,
    saltNonce: '1',
    predictedAddress: getAddress(SAFE_ADDRESS),
    threshold: 2,
    owners: [getAddress(OWNER_A), getAddress(OWNER_B)],
    deploymentTxHash: TX_HASH,
    deploymentStatus: 'deployed',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

function proposal(status: SafeProposalRecord['status'] = 'signed'): SafeProposalRecord {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    safeId: safeRecord().id,
    kind: 'transfer',
    chain: CHAIN,
    tokenAddress: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
    tokenSymbol: 'USDC',
    displayCurrency: 'USD',
    recipient: getAddress(OWNER_B),
    amountBase: '1000000',
    decimals: 6,
    nonce: 4,
    safeTxHash: ORIGINAL,
    executionTxHash: null,
    status,
    safeTx: safeCallData({
      to: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      data: '0x',
      nonce: 4,
    }),
    signatures: [
      { signer: getAddress(OWNER_A), signature: `0x${'aa'.repeat(65)}` },
      { signer: getAddress(OWNER_B), signature: `0x${'bb'.repeat(65)}` },
    ],
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

class MemorySafes implements SafesRepository {
  safe = safeRecord();
  current = proposal();

  async insertSafe(): Promise<SafeRecord> {
    return this.safe;
  }
  async findById(): Promise<SafeRecord | null> {
    return this.safe;
  }
  async findByAddress(): Promise<SafeRecord | null> {
    return null;
  }
  async findTreasury(): Promise<SafeRecord | null> {
    return this.safe;
  }
  async listByAccount(): Promise<SafeRecord[]> {
    return [this.safe];
  }
  async updateDeployment(): Promise<SafeRecord> {
    return this.safe;
  }
  async insertProposal(): Promise<SafeProposalRecord> {
    return this.current;
  }
  async findProposal(): Promise<SafeProposalRecord | null> {
    return this.current;
  }
  async findProposalByHash(): Promise<SafeProposalRecord | null> {
    return null;
  }
  async listProposals(): Promise<SafeProposalRecord[]> {
    return [this.current];
  }
  async updateProposal(
    _id: string,
    input: { status: SafeProposalRecord['status']; signatures: SafeProposalRecord['signatures']; executionTxHash: string | null },
  ): Promise<SafeProposalRecord> {
    this.current = {
      ...this.current,
      status: input.status,
      signatures: [...input.signatures],
      executionTxHash: input.executionTxHash,
    };
    return this.current;
  }
}

function failureReceipt(): SafeReceiptSnapshot {
  const event = parseAbiItem('event ExecutionFailure(bytes32 indexed txHash, uint256 payment)');
  const topics = encodeEventTopics({
    abi: [event],
    eventName: 'ExecutionFailure',
    args: { txHash: OTHER, payment: 0n },
  });
  const data = encodeAbiParameters([{ type: 'uint256' }], [0n]);
  return {
    state: 'success',
    confirmations: 2,
    logs: [{ address: getAddress(SAFE_ADDRESS), topics, data }],
  };
}

function serviceFor(repo: MemorySafes, nonce: number, receipt: SafeReceiptSnapshot) {
  let observed = false;
  const provider = {
    async readAccount() {
      return {
        codePresent: true,
        owners: repo.safe.owners,
        threshold: 2,
        nonce,
      };
    },
    async readReceipt() {
      return receipt;
    },
    async executionCall() {
      return { to: repo.safe.predictedAddress, data: '0x1234', value: '0', chainId: 11155111 };
    },
  } as unknown as SafeEscrowProvider;
  return {
    observed: () => observed,
    service: createSafeService({
      repo,
      provider,
      observer: {
        async observe() {
          observed = true;
          throw new Error('token matcher should not run for an execution failure');
        },
      },
      async requireManager() {},
      async requireReader() {},
      audit: { async record() {} },
      selectedChain: () => CHAIN,
      now: () => Date.parse('2026-11-03T00:00:00Z'),
    }),
  };
}

describe('Safe service reconciliation', () => {
  it('does not mark a proposal replaced when the nonce is higher and the transaction cannot be read', async () => {
    const repo = new MemorySafes();
    const { service } = serviceFor(repo, 5, { state: 'missing', confirmations: 0, logs: [] });
    const result = await service.reconcile({
      userId: 'user',
      accountId: repo.safe.accountId ?? '',
      safeId: repo.safe.id,
      proposalId: repo.current.id,
    });
    expect(result.proposal.status).toBe('pending_reconciliation');
    expect(result.reconciliation.settlesTrade).toBe(false);
    expect(result.proposal.status).not.toBe('replaced');
  });

  it('marks the original proposal nonce_consumed when a different transaction fails', async () => {
    const repo = new MemorySafes();
    const { service, observed } = serviceFor(repo, 5, failureReceipt());
    const result = await service.reconcile({
      userId: 'user',
      accountId: repo.safe.accountId ?? '',
      safeId: repo.safe.id,
      proposalId: repo.current.id,
      txHash: TX_HASH,
    });
    expect(result.proposal.status).toBe('nonce_consumed');
    expect(result.reconciliation.settlesTrade).toBe(false);
    expect(result.reconciliation.executableOnChain).toBe('no');
    expect(observed()).toBe(false);
    expect(result.proposal.signatures).toHaveLength(2);
  });

  it('keeps a funded settlement unchanged when Rheza invalidates a proposal', async () => {
    const repo = new MemorySafes();
    const { service } = serviceFor(repo, 4, { state: 'missing', confirmations: 0, logs: [] });
    const invalidated = await service.invalidate({
      userId: 'user',
      accountId: repo.safe.accountId ?? '',
      safeId: repo.safe.id,
      proposalId: repo.current.id,
      settlement: 'funded',
    });
    expect(invalidated.settlement).toBe('funded');
    expect(invalidated.proposal.status).toBe('invalidated');
    expect(invalidated.proposal.signatures).toHaveLength(2);
    await expect(
      service.executionCall({
        userId: 'user',
        accountId: repo.safe.accountId ?? '',
        safeId: repo.safe.id,
        proposalId: repo.current.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('does not store a viewing challenge as a Safe signature', async () => {
    const repo = new MemorySafes();
    const owner = privateKeyToAccount(generatePrivateKey());
    repo.safe = { ...repo.safe, owners: [owner.address, getAddress(OWNER_B)] };
    const { service } = serviceFor(repo, 4, {
      state: 'success',
      confirmations: 2,
      logs: [],
    });
    const challenge = service.issueViewChallenge(repo.safe.id, owner.address);
    const viewSignature = await owner.signMessage({ message: challenge.challenge });
    const viewed = await service.proveOwner({
      safeId: repo.safe.id,
      address: owner.address,
      challenge: challenge.challenge,
      viewSignature,
    });
    expect(viewed.owners).toContain(owner.address);
    expect(repo.current.signatures.some((entry) => entry.signature === viewSignature)).toBe(false);
    await expect(
      service.proveAndSign({
        safeId: repo.safe.id,
        address: owner.address,
        challenge: challenge.challenge,
        viewSignature,
        proposalId: repo.current.id,
        safeSignature: viewSignature,
        publish: false,
        userId: 'user',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
