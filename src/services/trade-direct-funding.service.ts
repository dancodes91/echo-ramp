/**
 * Direct ERC-20 funding: the importer's wallet sends USDC straight to the
 * deployed trade Safe, without a treasury Safe proposal.
 *
 * Rheza builds the transfer call but never sends it. A reported hash is only a
 * claim; escrow funding is booked from the confirmed receipt log, once per
 * log, under the same trade lock and ledger as Safe-executed funding.
 */
import { getAddress } from 'viem';

import { evmMonitorAdapter, type EvmTransferObservation } from '../adapters/evm-monitor.adapter.js';
import { getPool } from '../db/client.js';
import { safesRepo } from '../db/repositories/safes.repo.js';
import { tradeEscrowRepo } from '../db/repositories/trade-escrow.repo.js';
import {
  TERMINAL_DIRECT_FUNDING,
  tradeDirectFundingsRepo,
  type DirectFundingRecord,
} from '../db/repositories/trade-direct-fundings.repo.js';
import { workspacesRepo } from '../db/repositories/workspaces.repo.js';
import { money } from '../domain/money.js';
import { centsToTokenBase, erc20TransferCalldata } from '../domain/safe-escrow.js';
import { directFundingEffect, directFundingSources, ownersMatchSigners, sameAddress } from '../domain/trade-settlement.js';
import { AppError } from '../errors/app.error.js';
import { requireChain } from '../lib/chains.js';
import { requireToken } from '../lib/tokens.js';
import { ChainTransactionStatus, type ChainTransaction } from '../types/index.js';
import { auditService, type RecordAuditInput } from './audit.service.js';
import { workspaceService } from './workspace.service.js';

const SETTLEMENT_TOKEN = 'USDC';
const NO_MATCHING_LOG = 'The receipt has no USDC transfer of that amount from that wallet to the trade Safe.';
const ALREADY_COUNTED = 'This transfer log is already on the escrow ledger, so it was not counted again.';

export interface TradeDirectFundingDeps {
  observer: { observe(expected: ChainTransaction): Promise<EvmTransferObservation> };
  audit: { record(input: RecordAuditInput): Promise<unknown> };
}

function parseCents(value: string): bigint {
  if (!/^\d{1,60}$/.test(value) || BigInt(value) === 0n) {
    throw new AppError('amount_invalid', 'Enter the funding amount in whole cents.', 400);
  }
  return BigInt(value);
}

function wholeCents(value: string): bigint {
  return BigInt(value.split('.')[0] || '0');
}

export function directFundingView(record: DirectFundingRecord) {
  return {
    id: record.id,
    tx_hash: record.txHash,
    from_address: record.fromAddress,
    to_address: record.toAddress,
    chain: record.chain,
    token_symbol: record.tokenSymbol,
    usd_cents: record.usdCents,
    amount_base: record.amountBase,
    status: record.status,
    confirmations: record.confirmations,
    failure_reason: record.failureReason,
    escrow_funding: record.status === 'confirmed',
    created_at: record.createdAt,
  };
}

function expectation(record: DirectFundingRecord): ChainTransaction {
  return {
    id: record.id,
    accountId: record.tradeId,
    initiatedBy: null,
    chain: record.chain,
    txHash: record.txHash,
    logIndex: null,
    direction: 'in',
    fromAddress: record.fromAddress,
    toAddress: record.toAddress,
    tokenAddress: record.tokenAddress,
    amount: money(BigInt(record.amountBase), record.decimals, record.tokenSymbol),
    blockNumber: null,
    confirmations: 0,
    requiredConfirmations: requireChain(record.chain).confirmations,
    status: ChainTransactionStatus.Pending,
    railOrderId: null,
    failureReason: null,
    firstSeenAt: new Date(0),
    confirmedAt: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

export function createTradeDirectFundingService(deps: TradeDirectFundingDeps) {
  async function context(userId: string, tradeId: string, requireFinancialAccess: boolean) {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await workspaceService.signingSide(userId, trade);
    if (side !== 'importer') {
      throw new AppError('funding_denied', 'The importer funds the trade Safe.', 403);
    }
    if (requireFinancialAccess) await workspaceService.requireTradeFinancialAccess(trade);
    if (!trade.effectiveTermsVersionId) {
      throw new AppError('terms_not_locked', 'Funding opens after both businesses lock the terms.', 409);
    }
    const signers = await workspacesRepo.findTradeSigners(trade.id);
    const tradeSafe = signers?.safeId ? await safesRepo.findById(signers.safeId) : null;
    if (!signers || !tradeSafe || tradeSafe.deploymentStatus !== 'deployed') {
      throw new AppError('safe_not_deployed', 'The trade Safe has to be deployed before it is funded.', 409);
    }
    if (!ownersMatchSigners(tradeSafe.owners, tradeSafe.threshold, signers)) {
      throw new AppError('safe_signers_mismatch', 'The deployed Safe owners or threshold do not match the authorized trade signers.', 409);
    }
    const importerTreasury = await safesRepo.findTreasury(trade.importerAccountId);
    const sources = directFundingSources({
      importerOwner: signers.importerOwner,
      importerTreasury: importerTreasury?.predictedAddress ?? null,
    });
    const token = requireToken(tradeSafe.chain, SETTLEMENT_TOKEN);
    return { trade, tradeSafe, token, sources };
  }

  function requireSource(sources: readonly string[], fromAddress: string): string {
    const from = getAddress(fromAddress);
    if (!sources.some((source) => sameAddress(source, from))) {
      throw new AppError(
        'funding_source_invalid',
        'Direct funding comes from the importer signer wallet registered on this trade, or the importer treasury.',
        400,
      );
    }
    return from;
  }

  async function requireRoom(tradeId: string, tradeCents: bigint, confirmedCents: bigint, cents: bigint, excludingId: string | null) {
    const submitted = await tradeDirectFundingsRepo.submittedCents(tradeId, excludingId);
    if (confirmedCents + submitted + cents > tradeCents) {
      throw new AppError(
        'amount_invalid',
        'Confirmed and pending funding cannot exceed the effective terms.',
        400,
        undefined,
        { remaining_cents: (tradeCents - confirmedCents - submitted).toString() },
      );
    }
  }

  async function book(userId: string, record: DirectFundingRecord, observation: EvmTransferObservation & { state: 'confirmed' }) {
    const client = await getPool().connect();
    let booked: DirectFundingRecord | null = null;
    let effect: 'fund' | 'unmatched' | 'counted' = 'counted';
    let addCents = 0n;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM trades WHERE id = $1 FOR UPDATE', [record.tradeId]);
      const locked = await tradeDirectFundingsRepo.lock(client, record.id);
      if (!locked || TERMINAL_DIRECT_FUNDING.has(locked.status)) {
        await client.query('COMMIT');
        return locked ?? record;
      }
      const loaded = await context(userId, record.tradeId, false);
      const claimed = await tradeEscrowRepo.claimTransfer(client, {
        tradeId: record.tradeId,
        proposalId: null,
        directFundingId: record.id,
        chain: record.chain,
        txHash: record.txHash,
        logIndex: observation.logIndex,
        fromAddress: record.fromAddress,
        toAddress: record.toAddress,
      });
      if (!claimed) {
        booked = await tradeDirectFundingsRepo.setObservation(record.id, {
          status: 'rejected',
          confirmations: observation.confirmations,
          logIndex: observation.logIndex,
          failureReason: ALREADY_COUNTED,
        }, client);
        await client.query('COMMIT');
        return booked ?? record;
      }
      const sums = await tradeEscrowRepo.sumsExcluding(client, record.tradeId, claimed.id);
      const tradeCents = wholeCents(loaded.trade.usdCents);
      const decision = directFundingEffect({
        fromAddress: record.fromAddress,
        recipient: record.toAddress,
        tokenAddress: record.tokenAddress,
        amountBase: BigInt(record.amountBase),
        decimals: record.decimals,
        expectedToken: loaded.token.address,
        tradeSafeAddress: loaded.tradeSafe.predictedAddress,
        allowedSources: loaded.sources,
        tradeCents,
        confirmedFundedCents: sums.fundedCents,
      });
      effect = decision.effect;
      addCents = decision.addCents;
      await tradeEscrowRepo.finishTransfer(client, {
        transferId: claimed.id,
        proposalId: null,
        txHash: record.txHash,
        logIndex: observation.logIndex,
        effect: decision.effect === 'fund' ? 'funding' : 'unmatched',
        usdCents: decision.addCents,
        tradeId: record.tradeId,
        milestoneId: null,
        tradeCents,
      });
      booked = await tradeDirectFundingsRepo.setObservation(record.id, {
        status: decision.effect === 'fund' ? 'confirmed' : 'unmatched',
        confirmations: observation.confirmations,
        logIndex: observation.logIndex,
        failureReason: decision.effect === 'fund' ? null : decision.reason,
      }, client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (effect === 'fund') {
      await workspacesRepo.insertActivity(
        record.tradeId,
        `A confirmed USDC transfer of ${addCents.toString()} cents from the importer wallet reached the deployed trade Safe. This is the escrow funding record.`,
      );
    } else if (effect === 'unmatched') {
      await workspacesRepo.insertActivity(
        record.tradeId,
        'A confirmed wallet transfer to the trade Safe is flagged for reconciliation. It did not change the escrow balance.',
      );
    }
    await deps.audit.record({
      actorType: 'user',
      actorId: userId,
      action: effect === 'fund' ? 'trade.direct_funding_confirmed' : 'trade.direct_funding_unmatched',
      resourceType: 'trade_direct_funding',
      resourceId: record.id,
      changes: {
        trade_id: record.tradeId,
        chain: record.chain,
        tx_hash: record.txHash,
        log_index: observation.logIndex,
        usd_cents: addCents.toString(),
      },
    });
    return booked ?? record;
  }

  async function observe(userId: string, record: DirectFundingRecord): Promise<DirectFundingRecord> {
    const observation = await deps.observer.observe(expectation(record));
    if (observation.state === 'confirmed') {
      return book(userId, record, observation);
    }
    const next = observation.state === 'reverted'
      ? { status: 'reverted' as const, failureReason: 'The transaction reverted on chain.' }
      : observation.state === 'mismatch'
        ? { status: 'rejected' as const, failureReason: NO_MATCHING_LOG }
        : { status: 'submitted' as const, failureReason: null };
    const updated = await tradeDirectFundingsRepo.setObservation(record.id, {
      status: next.status,
      confirmations: observation.confirmations,
      logIndex: observation.logIndex,
      failureReason: next.failureReason,
    });
    return updated ?? record;
  }

  return {
    /** The unsigned ERC-20 transfer for the importer's own wallet to send. */
    async prepareCall(userId: string, tradeId: string, input: { fromAddress: string; usdCents: string }) {
      const loaded = await context(userId, tradeId, true);
      const from = requireSource(loaded.sources, input.fromAddress);
      const cents = parseCents(input.usdCents);
      await requireRoom(
        loaded.trade.id,
        wholeCents(loaded.trade.usdCents),
        wholeCents(loaded.trade.confirmedFundedCents),
        cents,
        null,
      );
      const amountBase = centsToTokenBase(cents, loaded.token.decimals);
      const chain = requireChain(loaded.tradeSafe.chain);
      return {
        call: {
          to: loaded.token.address,
          data: erc20TransferCalldata(loaded.tradeSafe.predictedAddress, amountBase),
          value: '0',
          chain_id: chain.evmChainId,
        },
        from_address: from,
        recipient: loaded.tradeSafe.predictedAddress,
        token_symbol: loaded.token.symbol,
        token_address: loaded.token.address,
        decimals: loaded.token.decimals,
        chain: loaded.tradeSafe.chain,
        chain_name: chain.name,
        usd_cents: cents.toString(),
        amount_base: amountBase.toString(),
      };
    },

    /**
     * Records the hash of a transfer the importer sent and reads its receipt.
     * Reporting the same hash again re-reads a receipt that was not final.
     */
    async report(userId: string, tradeId: string, input: { txHash: string; fromAddress: string; usdCents: string }) {
      const loaded = await context(userId, tradeId, false);
      const from = requireSource(loaded.sources, input.fromAddress);
      const cents = parseCents(input.usdCents);
      const amountBase = centsToTokenBase(cents, loaded.token.decimals);
      const txHash = input.txHash.toLowerCase();
      let record = await tradeDirectFundingsRepo.findByTx(loaded.tradeSafe.chain, txHash);
      if (record && record.tradeId !== loaded.trade.id) {
        throw new AppError('transfer_already_reported', 'This transaction is already reported on another trade.', 409);
      }
      if (record && TERMINAL_DIRECT_FUNDING.has(record.status)) {
        return record;
      }
      const tradeCents = wholeCents(loaded.trade.usdCents);
      const confirmedCents = wholeCents(loaded.trade.confirmedFundedCents);
      if (!record) {
        await requireRoom(loaded.trade.id, tradeCents, confirmedCents, cents, null);
        record = await tradeDirectFundingsRepo.insert({
          tradeId: loaded.trade.id,
          reportedByUserId: userId,
          chain: loaded.tradeSafe.chain,
          txHash,
          fromAddress: from,
          toAddress: loaded.tradeSafe.predictedAddress,
          tokenSymbol: loaded.token.symbol,
          tokenAddress: loaded.token.address,
          decimals: loaded.token.decimals,
          usdCents: cents,
          amountBase,
        }) ?? await tradeDirectFundingsRepo.findByTx(loaded.tradeSafe.chain, txHash);
        if (!record) throw new AppError('transfer_already_reported', 'This transaction was reported at the same time. Try again.', 409);
        if (record.tradeId !== loaded.trade.id) {
          throw new AppError('transfer_already_reported', 'This transaction is already reported on another trade.', 409);
        }
        await deps.audit.record({
          actorType: 'user',
          actorId: userId,
          action: 'trade.direct_funding_reported',
          resourceType: 'trade_direct_funding',
          resourceId: record.id,
          changes: { trade_id: loaded.trade.id, chain: record.chain, tx_hash: txHash, usd_cents: cents.toString() },
        });
      } else if (!sameAddress(record.fromAddress, from) || BigInt(record.usdCents) !== cents) {
        await requireRoom(loaded.trade.id, tradeCents, confirmedCents, cents, record.id);
        record = await tradeDirectFundingsRepo.redeclare(record.id, { fromAddress: from, usdCents: cents, amountBase }) ?? record;
      }
      return observe(userId, record);
    },

    async list(tradeId: string): Promise<DirectFundingRecord[]> {
      return tradeDirectFundingsRepo.listForTrade(tradeId);
    },
  };
}

export const tradeDirectFundingService = createTradeDirectFundingService({
  observer: evmMonitorAdapter,
  audit: auditService,
});
