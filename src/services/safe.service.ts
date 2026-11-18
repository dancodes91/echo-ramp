/**
 * Safe treasury and trade proposals.
 *
 * The caller's wallet signs and pays gas. This service checks the account,
 * the exact Safe transaction, and the chain outcome. It does not hold a key.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { getAddress, isHex, recoverMessageAddress, type Hex } from 'viem';

import { evmMonitorAdapter, type EvmTransferObservation } from '../adapters/evm-monitor.adapter.js';
import { safeProtocolAdapter } from '../adapters/safe/safe-protocol.adapter.js';
import type {
  PreparedSafeTransaction,
  SafeContractCall,
  SafeEscrowProvider,
} from '../adapters/safe/safe.provider.js';
import { config } from '../config/index.js';
import {
  applicationWillExecute,
  assertProposalDestination,
  assertSafeChain,
  assertSameBinding,
  assertTradeSigners,
  assertTreasurySigners,
  assertViewerControlsAddress,
  centsToTokenBase,
  classifyDeployment,
  countUniqueOwnerSignatures,
  describeAsset,
  erc20TransferCalldata,
  markInvalidated,
  normalizeOwners,
  readSafeExecutionEvent,
  reconcileProposal,
  safeCallData,
  saltNonceFor,
  sameOwnerSet,
  settlementAfterInvalidation,
  statusAfterPreparingReplacement,
  type ChainExecution,
  type ProposalKind,
  type Reconciliation,
  type SafeKind,
  type SafeTxData,
  type TradeSettlement,
} from '../domain/safe-escrow.js';
import { money } from '../domain/money.js';
import { safesRepo, type SafeProposalRecord, type SafeRecord, type SafesRepository } from '../db/repositories/safes.repo.js';
import { accountsRepo } from '../db/repositories/accounts.repo.js';
import { workspacesRepo } from '../db/repositories/workspaces.repo.js';
import { AppError, NotFoundError } from '../errors/app.error.js';
import { ConfigurationError } from '../errors/configuration.error.js';
import { ValidationError } from '../errors/validation.error.js';
import { requireChain } from '../lib/chains.js';
import { requireToken } from '../lib/tokens.js';
import { AccountAccessRole, AccountType, ChainTransactionStatus, type ChainTransaction } from '../types/index.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { auditService, type RecordAuditInput } from './audit.service.js';

const VIEW_CHALLENGE_MS = 10 * 60 * 1000;

export interface SafeServiceDeps {
  provider: SafeEscrowProvider;
  repo: SafesRepository;
  observer: { observe(expected: ChainTransaction): Promise<EvmTransferObservation> };
  requireManager: (userId: string, accountId: string) => Promise<void>;
  requireReader: (userId: string, accountId: string) => Promise<void>;
  audit: { record(input: RecordAuditInput): Promise<unknown> };
  selectedChain: () => string;
  now: () => number;
}

export interface SafeProposalDraft {
  kind: ProposalKind;
  recipient?: string;
  amountCents?: string;
  tradeSafe?: string;
  importerTreasury?: string;
  exporterTreasury?: string;
  tradeId?: string;
  termsVersionId?: string;
  milestoneId?: string | null;
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505';
}

function parseCents(value: string): bigint {
  if (!/^\d{1,60}$/.test(value)) {
    throw new ValidationError('Amount must be an integer number of cents');
  }
  return BigInt(value);
}

function challengeMac(payload: string): string {
  return createHmac('sha256', config.HMAC_SECRET_SALT).update(payload).digest('base64url');
}

function sameMac(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export class SafeService {
  constructor(private readonly deps: SafeServiceDeps) {}

  selectedChain(): string {
    const chain = this.deps.selectedChain();
    assertSafeChain(chain, chain);
    return chain;
  }

  issueViewChallenge(safeId: string, address: string): { challenge: string; expiresAt: string } {
    const checksummed = getAddress(address);
    const expiresAt = this.deps.now() + VIEW_CHALLENGE_MS;
    const payload = `${safeId}.${checksummed.toLowerCase()}.${expiresAt}`;
    return {
      challenge: `${payload}.${challengeMac(payload)}`,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  async createSafe(input: {
    userId: string;
    accountId: string;
    kind: SafeKind;
    owners: readonly string[];
    threshold: number;
  }): Promise<{ safe: SafeRecord; deployment: SafeContractCall | null }> {
    await this.deps.requireManager(input.userId, input.accountId);
    const chain = this.selectedChain();
    const owners = normalizeOwners(input.owners);
    if (input.kind === 'treasury') {
      assertTreasurySigners(owners, input.threshold);
      const existing = await this.deps.repo.findTreasury(input.accountId);
      if (existing) {
        return this.deploymentResponse(await this.refreshSafe(existing));
      }
    } else {
      assertTradeSigners(owners, input.threshold);
    }

    const id = randomUUID();
    const saltNonce = saltNonceFor(id);
    const predictedAddress = await this.deps.provider.predictAddress({
      chain,
      owners,
      threshold: input.threshold,
      saltNonce,
    });
    let created: SafeRecord;
    try {
      created = await this.deps.repo.insertSafe({
        id,
        kind: input.kind,
        accountId: input.accountId,
        chain,
        saltNonce,
        predictedAddress,
        threshold: input.threshold,
        owners,
      });
    } catch (error) {
      if (input.kind === 'treasury' && uniqueViolation(error)) {
        const existing = await this.deps.repo.findTreasury(input.accountId);
        if (existing) {
          return this.deploymentResponse(await this.refreshSafe(existing));
        }
      }
      throw error;
    }
    await this.deps.audit.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'safe.created',
      resourceType: 'safe',
      resourceId: created.id,
      changes: { kind: created.kind, chain, threshold: created.threshold },
    });
    return this.deploymentResponse(await this.refreshSafe(created));
  }

  async createLinkedProposal(safeId: string, draft: SafeProposalDraft): Promise<SafeProposalRecord> {
    const found = await this.deps.repo.findById(safeId);
    if (!found) {
      throw new NotFoundError('Safe not found');
    }
    await this.requireProposalBusiness(found, draft.tradeId ?? found.tradeId, draft.kind);
    return this.insertProposal(await this.refreshSafe(found), draft);
  }

  async listSafes(userId: string, accountId: string): Promise<SafeRecord[]> {
    await this.deps.requireReader(userId, accountId);
    const safes = await this.deps.repo.listByAccount(accountId);
    const refreshed: SafeRecord[] = [];
    for (const safe of safes) {
      refreshed.push(await this.refreshSafe(safe));
    }
    return refreshed;
  }

  async getSafe(userId: string, accountId: string, safeId: string): Promise<SafeRecord> {
    await this.deps.requireReader(userId, accountId);
    const safe = await this.requireAccountSafe(accountId, safeId);
    return this.refreshSafe(safe);
  }

  async proposalsFor(safeId: string): Promise<SafeProposalRecord[]> {
    return this.deps.repo.listProposals(safeId);
  }

  /** The deployment call for a recorded Safe that is not deployed yet, or null. */
  async deploymentFor(input: {
    userId: string;
    accountId: string;
    safeId: string;
  }): Promise<{ safe: SafeRecord; deployment: SafeContractCall | null }> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    return this.deploymentResponse(await this.refreshSafe(safe));
  }

  async recordDeployment(input: {
    userId: string;
    accountId: string;
    safeId: string;
    txHash: string;
  }): Promise<{ safe: SafeRecord; deployment: SafeContractCall | null }> {
    await this.deps.requireManager(input.userId, input.accountId);
    if (!isHex(input.txHash) || input.txHash.length !== 66) {
      throw new ValidationError('Deployment transaction hash must be a 32-byte hex string');
    }
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    const current = await this.refreshSafe(safe);
    const decision = await this.observeDeployment(current);
    if (decision.retry !== 'submit' && current.deploymentTxHash?.toLowerCase() !== input.txHash.toLowerCase()) {
      throw new ValidationError('This Safe deployment is already submitted or deployed. Rheza will not send it again.');
    }
    await this.deps.repo.updateDeployment(current.id, {
      status: 'deployment_pending',
      txHash: input.txHash,
    });
    const updated = await this.deps.repo.findById(current.id);
    if (!updated) {
      throw new NotFoundError('Safe not found');
    }
    return this.deploymentResponse(await this.refreshSafe(updated));
  }

  async createProposal(input: {
    userId: string;
    accountId: string;
    safeId: string;
    draft: SafeProposalDraft;
  }): Promise<SafeProposalRecord> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.refreshSafe(await this.requireAccountSafe(input.accountId, input.safeId));
    return this.insertProposal(safe, input.draft);
  }

  async addSignature(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
    signature: string;
    publish: boolean;
  }): Promise<SafeProposalRecord> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    return this.recordSafeSignature(safe, input.proposalId, input.signature, input.publish, input.userId);
  }

  async proposalTypedData(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
  }): Promise<PreparedSafeTransaction> {
    await this.deps.requireReader(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    await this.reviewBoundProposal(safe, proposal);
    if (!applicationWillExecute(proposal.status)) {
      throw new ValidationError('Rheza will not collect a signature for this proposal.');
    }
    return this.preparedFromProposal(safe, proposal);
  }

  async executionCall(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
  }): Promise<SafeContractCall> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    return this.buildExecutionCall(safe, proposal);
  }

  async recordExecution(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
    txHash: string;
  }): Promise<{ proposal: SafeProposalRecord; reconciliation: Reconciliation }> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    return this.recordExecutionHash(safe, proposal, input.txHash, input.userId);
  }

  async reconcile(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
    txHash?: string;
  }): Promise<{ proposal: SafeProposalRecord; reconciliation: Reconciliation }> {
    await this.deps.requireReader(userIdFrom(input), input.accountId);
    const safe = await this.refreshSafe(await this.requireAccountSafe(input.accountId, input.safeId));
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    return this.reconcileProposal(safe, proposal, input.txHash);
  }

  async invalidate(input: {
    userId: string;
    accountId: string;
    safeId: string;
    proposalId: string;
    settlement: TradeSettlement;
  }): Promise<{ proposal: SafeProposalRecord; settlement: TradeSettlement }> {
    await this.deps.requireManager(input.userId, input.accountId);
    const safe = await this.requireAccountSafe(input.accountId, input.safeId);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    const next = markInvalidated(proposal.status);
    const settlement = settlementAfterInvalidation(input.settlement);
    if (next === proposal.status) {
      return { proposal, settlement };
    }
    const updated = await this.deps.repo.updateProposal(proposal.id, {
      status: next,
      signatures: proposal.signatures,
      executionTxHash: proposal.executionTxHash,
    });
    await this.deps.audit.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'safe.proposal_invalidated',
      resourceType: 'safe_proposal',
      resourceId: proposal.id,
      changes: { status: next },
    });
    return { proposal: updated, settlement };
  }

  async proveOwner(input: {
    safeId: string;
    address: string;
    challenge: string;
    viewSignature: string;
  }): Promise<SafeRecord> {
    const safe = await this.deps.repo.findById(input.safeId);
    if (!safe) {
      throw new NotFoundError('Safe not found');
    }
    await this.assertOwnerView(safe, input.address, input.challenge, input.viewSignature);
    return this.refreshSafe(safe);
  }

  async proveAndTypedData(input: {
    safeId: string;
    address: string;
    challenge: string;
    viewSignature: string;
    proposalId: string;
  }): Promise<PreparedSafeTransaction> {
    const safe = await this.proveOwner(input);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    await this.requireFacilitatedMovement(safe, proposal);
    await this.reviewBoundProposal(safe, proposal);
    if (!applicationWillExecute(proposal.status)) {
      throw new ValidationError('Rheza will not collect a signature for this proposal.');
    }
    return this.preparedFromProposal(safe, proposal);
  }

  async proveAndSign(input: {
    safeId: string;
    address: string;
    challenge: string;
    viewSignature: string;
    proposalId: string;
    safeSignature: string;
    publish: boolean;
    userId: string;
  }): Promise<SafeProposalRecord> {
    const safe = await this.proveOwner(input);
    if (storedViewSignature(input.viewSignature, input.safeSignature)) {
      throw new ValidationError('The viewing signature is not the Safe transaction signature');
    }
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    await this.requireFacilitatedMovement(safe, proposal);
    return this.recordSafeSignature(safe, input.proposalId, input.safeSignature, input.publish, input.userId);
  }

  async proveAndExecutionCall(input: {
    safeId: string;
    address: string;
    challenge: string;
    viewSignature: string;
    proposalId: string;
  }): Promise<SafeContractCall> {
    const safe = await this.proveOwner(input);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    await this.requireFacilitatedMovement(safe, proposal);
    return this.buildExecutionCall(safe, proposal);
  }

  async proveAndRecordExecution(input: {
    safeId: string;
    address: string;
    challenge: string;
    viewSignature: string;
    proposalId: string;
    txHash: string;
    userId: string;
  }): Promise<{ proposal: SafeProposalRecord; reconciliation: Reconciliation }> {
    const safe = await this.proveOwner(input);
    const proposal = await this.requireProposal(safe.id, input.proposalId);
    await this.requireFacilitatedMovement(safe, proposal);
    return this.recordExecutionHash(safe, proposal, input.txHash, input.userId);
  }

  private async requireProposalBusiness(
    safe: SafeRecord,
    tradeId: string | null | undefined,
    kind: SafeProposalRecord['kind'],
  ): Promise<void> {
    if (tradeId) {
      const trade = await workspacesRepo.findTrade(tradeId);
      if (!trade) {
        throw new NotFoundError('Trade not found');
      }
      await businessStandingService.requireFinancialAccess(trade.importerAccountId);
      await businessStandingService.requireFinancialAccess(trade.exporterAccountId);
      if ((kind === 'release' || kind === 'refund') && trade.commercialPhase === 'frozen') {
        throw new AppError('trade_frozen', 'A frozen trade cannot create, sign, or execute a release or refund.', 409);
      }
      return;
    }
    if (!safe.accountId) {
      throw new ValidationError('A Safe belongs to a business account');
    }
    await businessStandingService.requireFinancialAccess(safe.accountId);
  }

  private async requireFacilitatedMovement(safe: SafeRecord, proposal: SafeProposalRecord): Promise<void> {
    await this.requireProposalBusiness(safe, proposal.tradeId ?? safe.tradeId, proposal.kind);
  }

  private async requireAccountSafe(accountId: string, safeId: string): Promise<SafeRecord> {
    const safe = await this.deps.repo.findById(safeId);
    if (!safe || safe.accountId !== accountId) {
      throw new NotFoundError('Safe not found');
    }
    return safe;
  }

  private async requireProposal(safeId: string, proposalId: string): Promise<SafeProposalRecord> {
    const proposal = await this.deps.repo.findProposal(proposalId);
    if (!proposal || proposal.safeId !== safeId) {
      throw new NotFoundError('Safe proposal not found');
    }
    return proposal;
  }

  private async deploymentResponse(safe: SafeRecord): Promise<{ safe: SafeRecord; deployment: SafeContractCall | null }> {
    const decision = await this.observeDeployment(safe);
    if (decision.retry !== 'submit') {
      return { safe, deployment: null };
    }
    const deployment = await this.deps.provider.deploymentCall({
      chain: safe.chain,
      owners: safe.owners,
      threshold: safe.threshold,
      saltNonce: safe.saltNonce,
    });
    return { safe, deployment };
  }

  private async refreshSafe(safe: SafeRecord): Promise<SafeRecord> {
    const decision = await this.observeDeployment(safe);
    const updated = await this.deps.repo.updateDeployment(safe.id, {
      status: decision.status,
      txHash: safe.deploymentTxHash,
    });
    const proposals = await this.deps.repo.listProposals(updated.id);
    for (const proposal of proposals) {
      if (
        proposal.status === 'confirmed' ||
        proposal.status === 'failed' ||
        proposal.status === 'replaced' ||
        proposal.status === 'nonce_consumed'
      ) {
        continue;
      }
      await this.reconcileProposal(updated, proposal);
    }
    return (await this.deps.repo.findById(updated.id)) ?? updated;
  }

  private async observeDeployment(safe: SafeRecord) {
    const account = await this.deps.provider.readAccount(safe.chain, safe.predictedAddress);
    let receipt: 'none' | 'pending' | 'success' | 'reverted' | 'unreadable' = 'none';
    let confirmationsMet = false;
    if (safe.deploymentTxHash) {
      const snapshot = await this.deps.provider.readReceipt(safe.chain, safe.deploymentTxHash);
      const required = requireChain(safe.chain).confirmations;
      confirmationsMet = snapshot.confirmations >= required;
      if (snapshot.state === 'missing') {
        receipt = 'pending';
      } else if (snapshot.state === 'unreadable') {
        receipt = 'unreadable';
      } else if (snapshot.state === 'reverted') {
        receipt = confirmationsMet ? 'reverted' : 'pending';
      } else {
        receipt = confirmationsMet ? 'success' : 'pending';
      }
    }
    const decision = classifyDeployment({
      codePresent: account.codePresent,
      ownersMatch: account.codePresent && sameOwnerSet(account.owners, safe.owners),
      thresholdMatch: account.codePresent && account.threshold === safe.threshold,
      receipt,
      confirmationsMet,
      submissionRecorded: safe.deploymentTxHash !== null,
    });
    if (decision.status === 'deployed' && account.nonce === null) {
      return classifyDeployment({
        codePresent: true,
        ownersMatch: false,
        thresholdMatch: false,
        receipt: 'unreadable',
        confirmationsMet: false,
        submissionRecorded: true,
      });
    }
    return decision;
  }

  private async insertProposal(safe: SafeRecord, draft: SafeProposalDraft): Promise<SafeProposalRecord> {
    if (safe.deploymentStatus !== 'deployed') {
      throw new ValidationError('The Safe is not deployed');
    }
    const account = await this.deps.provider.readAccount(safe.chain, safe.predictedAddress);
    if (!account.codePresent || account.nonce === null || !sameOwnerSet(account.owners, safe.owners)) {
      throw new ValidationError('The Safe on chain does not match this record');
    }
    const token = requireToken(safe.chain, 'USDC');
    const identity = describeAsset({ asset: 'USDC', contract: token.address, chain: safe.chain });
    const built = await this.buildDraft(safe, draft, account.nonce, token.address, token.decimals);
    const prepared = await this.prepareBound(safe, built.safeTx, built.recipient, built.amountBase, token.address);
    const existing = await this.deps.repo.findProposalByHash(safe.id, prepared.safeTxHash);
    if (existing) {
      return existing;
    }
    const created = (draft.kind === 'release' || draft.kind === 'refund') && draft.tradeId
      ? await (await import('./trade-settlement.service.js')).tradeSettlementService.insertReservedProposal({
        safeId: safe.id,
        kind: draft.kind,
        chain: safe.chain,
        tokenAddress: identity.contract ?? token.address,
        tokenSymbol: identity.asset,
        recipient: built.recipient,
        amountBase: built.amountBase.toString(),
        decimals: token.decimals,
        nonce: account.nonce,
        safeTxHash: prepared.safeTxHash,
        safeTx: prepared.safeTx,
        tradeId: draft.tradeId,
        termsVersionId: draft.termsVersionId,
        milestoneId: draft.milestoneId,
      })
      : await this.deps.repo.insertProposal({
        safeId: safe.id,
        kind: draft.kind,
        chain: safe.chain,
        tokenAddress: identity.contract ?? token.address,
        tokenSymbol: identity.asset,
        recipient: built.recipient,
        amountBase: built.amountBase.toString(),
        decimals: token.decimals,
        nonce: account.nonce,
        safeTxHash: prepared.safeTxHash,
        safeTx: prepared.safeTx,
        tradeId: draft.tradeId,
        termsVersionId: draft.termsVersionId,
        milestoneId: draft.milestoneId,
      });
    if (draft.kind === 'nonce_replacement') {
      const originals = await this.deps.repo.listProposals(safe.id);
      for (const original of originals) {
        if (original.id === created.id || original.nonce !== created.nonce) {
          continue;
        }
        const unchanged = statusAfterPreparingReplacement(original.status);
        if (unchanged !== original.status) {
          throw new ValidationError('Preparing a replacement must not change the original proposal');
        }
      }
    }
    return created;
  }

  private async buildDraft(
    safe: SafeRecord,
    draft: SafeProposalDraft,
    nonce: number,
    tokenAddress: string,
    decimals: number,
  ): Promise<{ recipient: string; amountBase: bigint; safeTx: SafeTxData }> {
    if (draft.kind === 'nonce_replacement') {
      const recipient = getAddress(safe.predictedAddress);
      return {
        recipient,
        amountBase: 0n,
        safeTx: safeCallData({ to: recipient, data: '0x', nonce }),
      };
    }
    if (!draft.recipient || !draft.amountCents) {
      throw new ValidationError('A transfer needs a recipient and an amount in cents');
    }
    const recipient = getAddress(draft.recipient);
    const amountBase = centsToTokenBase(parseCents(draft.amountCents), decimals);
    if (draft.kind === 'funding') {
      const tradeSafe = await this.deps.repo.findByAddress(safe.chain, recipient);
      if (!tradeSafe || tradeSafe.kind !== 'trade') {
        throw new ValidationError('Funding is paid only to a trade Safe');
      }
      assertProposalDestination({ kind: 'funding', recipient, tradeSafe: tradeSafe.predictedAddress });
    } else if (draft.kind === 'release') {
      await this.requireTreasuryRecipient(safe.chain, recipient);
      assertProposalDestination({
        kind: 'release',
        recipient,
        exporterTreasury: draft.exporterTreasury,
      });
    } else if (draft.kind === 'refund') {
      await this.requireTreasuryRecipient(safe.chain, recipient);
      assertProposalDestination({
        kind: 'refund',
        recipient,
        importerTreasury: draft.importerTreasury,
      });
    }
    return {
      recipient,
      amountBase,
      safeTx: safeCallData({
        to: tokenAddress,
        data: erc20TransferCalldata(recipient, amountBase),
        nonce,
      }),
    };
  }

  private async requireTreasuryRecipient(chain: string, recipient: string): Promise<void> {
    const treasury = await this.deps.repo.findByAddress(chain, recipient);
    if (!treasury || treasury.kind !== 'treasury') {
      throw new ValidationError('This payment is only to a treasury Safe');
    }
  }

  private async prepareBound(
    safe: SafeRecord,
    safeTx: SafeTxData,
    recipient: string,
    amountBase: bigint,
    tokenAddress: string,
  ): Promise<PreparedSafeTransaction> {
    const prepared = await this.deps.provider.prepare({
      chain: safe.chain,
      safeAddress: safe.predictedAddress,
      safeTx,
    });
    assertSameBinding(
      {
        chainId: requireChain(safe.chain).evmChainId,
        safeAddress: safe.predictedAddress,
        nonce: safeTx.nonce,
        tokenAddress,
        recipient,
        amountBase,
        safeTxHash: prepared.safeTxHash,
        owners: safe.owners,
        threshold: safe.threshold,
      },
      {
        chainId: prepared.typedData.domain.chainId,
        safeAddress: prepared.typedData.domain.verifyingContract,
        nonce: prepared.safeTx.nonce,
        tokenAddress,
        recipient,
        amountBase,
        safeTxHash: prepared.safeTxHash,
        owners: safe.owners,
        threshold: safe.threshold,
      },
    );
    return prepared;
  }

  private async recordSafeSignature(
    safe: SafeRecord,
    proposalId: string,
    signature: string,
    publish: boolean,
    userId: string,
  ): Promise<SafeProposalRecord> {
    if (publish && !config.SAFE_TX_SERVICE_API_KEY) {
      throw new ConfigurationError(
        'SAFE_TX_SERVICE_API_KEY is not set. Rheza stored nothing and will not publish to another transaction service.',
      );
    }
    const proposal = await this.requireProposal(safe.id, proposalId);
    await this.reviewBoundProposal(safe, proposal);
    if (!applicationWillExecute(proposal.status)) {
      throw new ValidationError(
        'Rheza will not collect a signature for this proposal. Invalidation is not an on-chain cancellation.',
      );
    }
    const prepared = await this.preparedFromProposal(safe, proposal);
    const signer = getAddress(await this.deps.provider.recoverSigner(prepared, signature));
    if (!safe.owners.some((owner) => getAddress(owner) === signer)) {
      throw new ValidationError('The recovered signer is not an owner of this Safe');
    }
    const signatures = proposal.signatures.some((entry) => getAddress(entry.signer) === signer)
      ? proposal.signatures
      : [...proposal.signatures, { signer, signature }];
    const unique = countUniqueOwnerSignatures(
      signatures.map((entry) => entry.signer),
      safe.owners,
    );
    const status = unique >= safe.threshold && proposal.status === 'proposed' ? 'signed' : proposal.status;
    const updated = await this.deps.repo.updateProposal(proposal.id, {
      status,
      signatures,
      executionTxHash: proposal.executionTxHash,
    });
    if (publish) {
      const sender = signatures.find((entry) => getAddress(entry.signer) === signer);
      if (!sender) {
        throw new ValidationError('The recovered signer is not an owner of this Safe');
      }
      await this.deps.provider.publish({
        chain: safe.chain,
        safeAddress: safe.predictedAddress,
        safeTx: prepared.safeTx,
        safeTxHash: prepared.safeTxHash,
        senderAddress: sender.signer,
        senderSignature: sender.signature,
        confirmOnly: proposal.signatures.length > 0,
      });
    }
    await this.deps.audit.record({
      actorType: 'user',
      actorId: userId,
      action: 'safe.proposal_signed',
      resourceType: 'safe_proposal',
      resourceId: proposal.id,
      changes: { status, signatures: signatures.length },
    });
    return updated;
  }

  private async buildExecutionCall(safe: SafeRecord, proposal: SafeProposalRecord): Promise<SafeContractCall> {
    await this.reviewBoundProposal(safe, proposal);
    if (proposal.status === 'invalidated' || !applicationWillExecute(proposal.status)) {
      throw new ValidationError(
        'Rheza will not execute this proposal. That is not an on-chain cancellation. Collected signatures remain valid until the nonce is consumed.',
      );
    }
    if (proposal.status !== 'signed' && proposal.status !== 'submitted') {
      throw new ValidationError('The proposal does not have enough owner signatures');
    }
    if (proposal.executionTxHash) {
      throw new ValidationError('An execution is already recorded. Reconcile it before sending another.');
    }
    const unique = countUniqueOwnerSignatures(
      proposal.signatures.map((entry) => entry.signer),
      safe.owners,
    );
    if (unique < safe.threshold) {
      throw new ValidationError('The proposal does not have enough owner signatures');
    }
    return this.deps.provider.executionCall({
      chain: safe.chain,
      safeAddress: safe.predictedAddress,
      safeTx: proposal.safeTx,
      signatures: proposal.signatures,
    });
  }

  private async recordExecutionHash(
    safe: SafeRecord,
    proposal: SafeProposalRecord,
    txHash: string,
    userId: string,
  ): Promise<{ proposal: SafeProposalRecord; reconciliation: Reconciliation }> {
    if (!isHex(txHash) || txHash.length !== 66) {
      throw new ValidationError('Execution transaction hash must be a 32-byte hex string');
    }
    await this.reviewBoundProposal(safe, proposal);
    const status = proposal.status === 'signed' || proposal.status === 'proposed' ? 'submitted' : proposal.status;
    const recorded = await this.deps.repo.updateProposal(proposal.id, {
      status,
      signatures: proposal.signatures,
      executionTxHash: txHash,
    });
    await this.deps.audit.record({
      actorType: 'user',
      actorId: userId,
      action: 'safe.execution_recorded',
      resourceType: 'safe_proposal',
      resourceId: proposal.id,
      changes: { status },
    });
    return this.reconcileProposal(safe, recorded, txHash);
  }

  private async reconcileProposal(
    safe: SafeRecord,
    proposal: SafeProposalRecord,
    suppliedHash?: string,
  ): Promise<{ proposal: SafeProposalRecord; reconciliation: Reconciliation }> {
    const execution = await this.readExecution(safe, proposal, suppliedHash);
    const reconciliation = reconcileProposal({
      currentStatus: proposal.status,
      originalSafeTxHash: proposal.safeTxHash,
      execution,
    });
    let status = reconciliation.status;
    let executionTxHash = suppliedHash ?? proposal.executionTxHash;
    if (reconciliation.reason === 'outer_transaction_reverted') {
      executionTxHash = null;
      status = proposal.status === 'submitted' ? 'signed' : proposal.status;
    }
    if (reconciliation.reason === 'nonce_unchanged') {
      status = proposal.status;
    }
    const updated = await this.deps.repo.updateProposal(proposal.id, {
      status,
      signatures: proposal.signatures,
      executionTxHash,
    });
    const verifiedTransfer = execution.kind === 'event'
      && execution.tokenLog === 'match'
      && execution.confirmationsMet
      && Boolean(execution.txHash)
      && execution.logIndex != null
      && (updated.status === 'confirmed' || updated.status === 'replaced');
    if (verifiedTransfer && updated.tradeId && execution.kind === 'event' && execution.txHash && execution.logIndex != null) {
      const { tradeSettlementService } = await import('./trade-settlement.service.js');
      await tradeSettlementService.applyVerifiedTransfer({
        proposal: updated,
        txHash: execution.txHash,
        logIndex: execution.logIndex,
        fromAddress: safe.predictedAddress,
        confirmationsMet: true,
      });
    } else if (
      updated.tradeId
      && execution.kind === 'event'
      && execution.confirmationsMet
      && execution.tokenLog === 'mismatch'
      && execution.txHash
    ) {
      const { tradeSettlementService } = await import('./trade-settlement.service.js');
      await tradeSettlementService.flagForReconciliation({
        tradeId: updated.tradeId,
        proposalId: updated.id,
        chain: updated.chain,
        txHash: execution.txHash,
        logIndex: execution.logIndex ?? null,
        fromAddress: safe.predictedAddress,
        toAddress: updated.recipient,
      });
    }
    return { proposal: updated, reconciliation: { ...reconciliation, status } };
  }

  private async readExecution(
    safe: SafeRecord,
    proposal: SafeProposalRecord,
    suppliedHash?: string,
  ): Promise<ChainExecution> {
    const account = await this.deps.provider.readAccount(safe.chain, safe.predictedAddress);
    if (!account.codePresent || account.nonce === null) {
      return { kind: 'unreadable' };
    }
    const hash = suppliedHash ?? proposal.executionTxHash ?? undefined;
    if (account.nonce < proposal.nonce) {
      return { kind: 'unreadable' };
    }
    if (account.nonce === proposal.nonce) {
      if (!hash) {
        return { kind: 'nonce_unchanged' };
      }
      const receipt = await this.deps.provider.readReceipt(safe.chain, hash);
      if (receipt.state === 'missing') {
        return { kind: 'nonce_unchanged' };
      }
      if (receipt.state === 'reverted') {
        return { kind: 'outer_reverted' };
      }
      return { kind: 'unreadable' };
    }
    if (!hash) {
      return { kind: 'unreadable' };
    }
    const receipt = await this.deps.provider.readReceipt(safe.chain, hash);
    if (receipt.state === 'missing' || receipt.state === 'unreadable') {
      return { kind: 'unreadable' };
    }
    if (receipt.state === 'reverted') {
      return { kind: 'unreadable' };
    }
    const event = readSafeExecutionEvent(receipt.logs, safe.predictedAddress);
    if (!event) {
      return { kind: 'unreadable' };
    }
    const required = requireChain(safe.chain).confirmations;
    if (event.outcome === 'failure' || proposal.kind === 'nonce_replacement') {
      return {
        kind: 'event',
        safeTxHash: event.safeTxHash,
        outcome: event.outcome,
        tokenLog: 'not_applicable',
        confirmationsMet: receipt.confirmations >= required,
      };
    }
    const observation = await this.deps.observer.observe(transferExpectation(safe, proposal, hash));
    if (observation.state === 'confirmed') {
      if (observation.logIndex == null || !hash) return { kind: 'unreadable' };
      return {
        kind: 'event',
        safeTxHash: event.safeTxHash,
        outcome: 'success',
        tokenLog: 'match',
        confirmationsMet: true,
        txHash: hash,
        logIndex: observation.logIndex,
      };
    }
    if (observation.state === 'pending' && observation.reason === 'confirmations_pending') {
      return {
        kind: 'event',
        safeTxHash: event.safeTxHash,
        outcome: 'success',
        tokenLog: 'match',
        confirmationsMet: false,
        txHash: hash,
        logIndex: observation.logIndex,
      };
    }
    if (observation.state === 'mismatch') {
      return {
        kind: 'event',
        safeTxHash: event.safeTxHash,
        outcome: 'success',
        tokenLog: 'mismatch',
        confirmationsMet: observation.confirmations >= required,
        txHash: hash,
        logIndex: observation.logIndex,
      };
    }
    if (observation.state === 'reverted') {
      return { kind: 'outer_reverted' };
    }
    return { kind: 'unreadable' };
  }

  private async preparedFromProposal(
    safe: SafeRecord,
    proposal: SafeProposalRecord,
  ): Promise<PreparedSafeTransaction> {
    const prepared = await this.deps.provider.prepare({
      chain: safe.chain,
      safeAddress: safe.predictedAddress,
      safeTx: proposal.safeTx,
    });
    if (prepared.safeTxHash.toLowerCase() !== proposal.safeTxHash.toLowerCase()) {
      throw new ValidationError('Stored Safe transaction does not match the typed data');
    }
    assertSameBinding(
      {
        chainId: requireChain(safe.chain).evmChainId,
        safeAddress: safe.predictedAddress,
        nonce: proposal.nonce,
        tokenAddress: proposal.tokenAddress,
        recipient: proposal.recipient,
        amountBase: BigInt(proposal.amountBase),
        safeTxHash: proposal.safeTxHash,
        owners: safe.owners,
        threshold: safe.threshold,
      },
      {
        chainId: prepared.typedData.domain.chainId,
        safeAddress: prepared.typedData.domain.verifyingContract,
        nonce: prepared.typedData.message.nonce,
        tokenAddress: proposal.tokenAddress,
        recipient: proposal.recipient,
        amountBase: BigInt(proposal.amountBase),
        safeTxHash: prepared.safeTxHash,
        owners: safe.owners,
        threshold: safe.threshold,
      },
    );
    return prepared;
  }

  private async reviewBoundProposal(safe: SafeRecord, proposal: SafeProposalRecord): Promise<void> {
    void safe;
    if (!proposal.tradeId) return;
    const { tradeSettlementService } = await import('./trade-settlement.service.js');
    const decision = await tradeSettlementService.review(proposal);
    if (decision.action === 'ignore' || decision.action === 'allow') return;
    if (decision.action === 'invalidate' && proposal.status !== 'invalidated' && proposal.status !== 'confirmed') {
      await this.deps.repo.updateProposal(proposal.id, {
        status: 'invalidated',
        signatures: proposal.signatures,
        executionTxHash: proposal.executionTxHash,
      });
      proposal.status = 'invalidated';
    }
    throw new ValidationError(decision.reason);
  }

  private async assertOwnerView(
    safe: SafeRecord,
    address: string,
    challenge: string,
    viewSignature: string,
  ): Promise<void> {
    const checksummed = getAddress(address);
    const parts = challenge.split('.');
    if (parts.length !== 4) {
      throw new ValidationError('Viewing challenge is not valid');
    }
    const [safeId, claimed, expiresRaw, mac] = parts;
    const payload = `${safeId}.${claimed}.${expiresRaw}`;
    if (!sameMac(mac, challengeMac(payload))) {
      throw new ValidationError('Viewing challenge is not valid');
    }
    const expires = Number(expiresRaw);
    if (safeId !== safe.id || claimed !== checksummed.toLowerCase() || !Number.isFinite(expires) || expires < this.deps.now()) {
      throw new ValidationError('Viewing challenge is not valid');
    }
    let recovered: string;
    try {
      recovered = await recoverMessageAddress({ message: challenge, signature: viewSignature as Hex });
    } catch {
      throw new ValidationError('The viewing signature does not match the registered signer address');
    }
    assertViewerControlsAddress(recovered, checksummed);
    if (!safe.owners.some((owner) => getAddress(owner) === checksummed)) {
      throw new ValidationError('This address is not an owner of this Safe');
    }
  }
}

function userIdFrom(input: { userId: string }): string {
  return input.userId;
}

function storedViewSignature(viewSignature: string, safeSignature: string): boolean {
  return viewSignature.toLowerCase() === safeSignature.toLowerCase();
}

function transferExpectation(safe: SafeRecord, proposal: SafeProposalRecord, txHash: string): ChainTransaction {
  return {
    id: proposal.id,
    accountId: safe.accountId ?? safe.id,
    initiatedBy: null,
    chain: safe.chain,
    txHash,
    logIndex: null,
    direction: 'out',
    fromAddress: safe.predictedAddress,
    toAddress: proposal.recipient,
    tokenAddress: proposal.tokenAddress,
    amount: money(BigInt(proposal.amountBase), proposal.decimals, proposal.tokenSymbol),
    blockNumber: null,
    confirmations: 0,
    requiredConfirmations: requireChain(safe.chain).confirmations,
    status: ChainTransactionStatus.Pending,
    railOrderId: null,
    failureReason: null,
    firstSeenAt: new Date(0),
    confirmedAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

const defaultDeps: SafeServiceDeps = {
  provider: safeProtocolAdapter,
  repo: safesRepo,
  observer: evmMonitorAdapter,
  async requireManager(userId, accountId) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Admin);
    const account = await accountsRepo.findById(accountId);
    if (!account || account.type !== AccountType.Business) {
      throw new ValidationError('A Safe belongs to a business account');
    }
    await businessStandingService.requireFinancialAccess(accountId);
  },
  async requireReader(userId, accountId) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
  },
  audit: auditService,
  selectedChain: () => config.SAFE_CHAIN,
  now: () => Date.now(),
};

export const safeService = new SafeService(defaultDeps);

export function createSafeService(overrides: Partial<SafeServiceDeps>): SafeService {
  return new SafeService({ ...defaultDeps, ...overrides });
}
