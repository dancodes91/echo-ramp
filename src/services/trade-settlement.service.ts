import { AppError } from '../errors/app.error.js';
import { getPool } from '../db/client.js';
import { safesRepo, type InsertProposalInput, type SafeProposalRecord } from '../db/repositories/safes.repo.js';
import { tradeEscrowRepo } from '../db/repositories/trade-escrow.repo.js';
import { workspacesRepo } from '../db/repositories/workspaces.repo.js';
import {
  confirmedSettlement,
  openSettlementReservedCents,
  proposalReservesEscrow,
  reviewTradeProposal,
  settlementReservationFits,
  type TradeProposalReview,
} from '../domain/trade-settlement.js';
import { requireToken } from '../lib/tokens.js';

async function contextFor(proposal: SafeProposalRecord) {
  if (!proposal.tradeId) return null;
  const trade = await workspacesRepo.findTrade(proposal.tradeId);
  const signers = trade ? await workspacesRepo.findTradeSigners(trade.id) : null;
  const tradeSafe = signers?.safeId ? await safesRepo.findById(signers.safeId) : null;
  const milestone = proposal.milestoneId && trade
    ? (await workspacesRepo.listMilestones(trade.id)).find((item) => item.id === proposal.milestoneId) ?? null
    : null;
  const importerTreasury = trade ? await safesRepo.findTreasury(trade.importerAccountId) : null;
  const exporterTreasury = trade ? await safesRepo.findTreasury(trade.exporterAccountId) : null;
  return { trade, signers, tradeSafe, milestone, importerTreasury, exporterTreasury };
}

export const tradeSettlementService = {
  async review(proposal: SafeProposalRecord): Promise<TradeProposalReview> {
    const loaded = await contextFor(proposal);
    if (!loaded) return { action: 'ignore' as const };
    const decision = reviewTradeProposal({
      kind: proposal.kind,
      tradeId: proposal.tradeId,
      termsVersionId: proposal.termsVersionId,
      milestoneId: proposal.milestoneId,
      recipient: proposal.recipient,
      amountBase: proposal.amountBase,
      decimals: proposal.decimals,
      trade: loaded.trade
        ? {
            commercialPhase: loaded.trade.commercialPhase,
            effectiveTermsVersionId: loaded.trade.effectiveTermsVersionId,
            usdCents: loaded.trade.usdCents,
            confirmedFundedCents: loaded.trade.confirmedFundedCents,
          }
        : null,
      milestone: loaded.milestone
        ? { tradeId: loaded.milestone.tradeId, usdCents: loaded.milestone.usdCents }
        : null,
      tradeSafe: loaded.tradeSafe
        ? {
            address: loaded.tradeSafe.predictedAddress,
            owners: loaded.tradeSafe.owners,
            threshold: loaded.tradeSafe.threshold,
            deploymentStatus: loaded.tradeSafe.deploymentStatus,
          }
        : null,
      signers: loaded.signers
        ? {
            importerOwner: loaded.signers.importerOwner,
            exporterOwner: loaded.signers.exporterOwner,
            thirdOwner: loaded.signers.thirdOwner,
          }
        : null,
      importerTreasury: loaded.importerTreasury?.predictedAddress ?? null,
      exporterTreasury: loaded.exporterTreasury?.predictedAddress ?? null,
    });
    if (decision.action !== 'allow' || !proposal.tradeId) return decision;
    if (proposal.kind !== 'release' && proposal.kind !== 'refund') return decision;
    const proposals = await safesRepo.listProposalsForTrade(proposal.tradeId);
    const reserved = openSettlementReservedCents(proposals, proposal.id);
    const settled = await tradeEscrowRepo.settledOutCents(proposal.tradeId);
    const scale = 10n ** BigInt(proposal.decimals - 2);
    const base = BigInt(proposal.amountBase);
    if (base % scale !== 0n) {
      return { action: 'refuse', reason: 'The proposal amount is not a whole number of cents.' };
    }
    const next = base / scale;
    const confirmed = BigInt(loaded.trade?.confirmedFundedCents.split('.')[0] || '0');
    if (!settlementReservationFits({
      confirmedFundedCents: confirmed,
      settledOutCents: settled,
      reservedCents: reserved,
      nextCents: next,
    })) {
      return {
        action: 'refuse',
        reason: 'Open release and refund proposals cannot exceed the confirmed escrow balance.',
      };
    }
    return decision;
  },

  /**
   * Applies one verified ERC-20 log. A proposal status, signature, or submitted
   * hash does not reach this method. The same chain log is counted once.
   */
  async applyVerifiedTransfer(input: {
    proposal: SafeProposalRecord;
    txHash: string;
    logIndex: number;
    fromAddress: string;
    confirmationsMet: boolean;
  }): Promise<void> {
    const proposal = input.proposal;
    if (!proposal.tradeId) return;
    if (proposal.status !== 'confirmed' && proposal.status !== 'replaced') return;
    if (!input.confirmationsMet) return;
    const loaded = await contextFor(proposal);
    if (!loaded?.trade || !loaded.tradeSafe) {
      await workspacesRepo.insertActivity(
        proposal.tradeId,
        'A verified transfer was not applied because the trade Safe record is missing.',
      );
      return;
    }
    const token = requireToken(proposal.chain, proposal.tokenSymbol);
    const client = await getPool().connect();
    let activity: string | null = null;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM trades WHERE id = $1 FOR UPDATE', [proposal.tradeId]);
      const claimed = await tradeEscrowRepo.claimTransfer(client, {
        tradeId: proposal.tradeId,
        proposalId: proposal.id,
        chain: proposal.chain,
        txHash: input.txHash,
        logIndex: input.logIndex,
        fromAddress: input.fromAddress,
        toAddress: proposal.recipient,
      });
      if (!claimed) {
        await client.query('COMMIT');
        return;
      }
      const sums = await tradeEscrowRepo.sumsExcluding(client, proposal.tradeId, claimed.id);
      const effect = confirmedSettlement({
        status: proposal.status,
        confirmationsMet: true,
        kind: proposal.kind,
        recipient: proposal.recipient,
        fromAddress: input.fromAddress,
        amountBase: BigInt(proposal.amountBase),
        decimals: proposal.decimals,
        tokenAddress: proposal.tokenAddress,
        expectedToken: token.address,
        tradeSafeAddress: loaded.tradeSafe.predictedAddress,
        exporterTreasury: loaded.exporterTreasury?.predictedAddress ?? null,
        importerTreasury: loaded.importerTreasury?.predictedAddress ?? null,
        milestoneCents: loaded.milestone ? BigInt(loaded.milestone.usdCents.split('.')[0] || '0') : null,
        tradeCents: BigInt(loaded.trade.usdCents.split('.')[0] || '0'),
        confirmedFundedCents: sums.fundedCents,
        settledOutCents: sums.settledOutCents,
      });
      const appliedEffect = effect.effect === 'fund'
        ? 'funding'
        : effect.effect === 'release' || effect.effect === 'refund'
          ? effect.effect
          : 'unmatched';
      await tradeEscrowRepo.finishTransfer(client, {
        transferId: claimed.id,
        proposalId: proposal.id,
        txHash: input.txHash,
        logIndex: input.logIndex,
        effect: appliedEffect,
        usdCents: appliedEffect === 'unmatched' ? 0n : effect.addCents,
        tradeId: proposal.tradeId,
        milestoneId: proposal.milestoneId,
        tradeCents: BigInt(loaded.trade.usdCents.split('.')[0] || '0'),
      });
      await client.query('COMMIT');
      if (effect.effect === 'fund') {
        activity = `A confirmed transfer of ${effect.addCents.toString()} cents from the importer treasury reached the deployed trade Safe. This is the escrow funding record.`;
      } else if (effect.effect === 'release') {
        activity = 'A confirmed Safe transfer released this milestone to the exporter treasury. Commercial acceptance, signatures, and submission did not do this.';
      } else if (effect.effect === 'refund') {
        activity = 'A confirmed Safe transfer refunded this milestone to the importer treasury. Commercial acceptance, signatures, and submission did not do this.';
      } else {
        activity = 'An on-chain transfer is flagged for reconciliation. The source, recipient, token, amount, or remaining escrow balance did not match, so the escrow balance was not changed.';
      }
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (activity) await workspacesRepo.insertActivity(proposal.tradeId, activity);
  },

  /**
   * Reserves escrow for one release or refund. The trade row is locked for the
   * check and the insert, so two concurrent requests cannot both reserve the
   * same remaining balance.
   */
  async insertReservedProposal(input: InsertProposalInput): Promise<SafeProposalRecord> {
    if (!input.tradeId || !input.milestoneId) {
      throw new AppError('milestone_required', 'A release or refund names one milestone.', 400);
    }
    if (input.kind !== 'release' && input.kind !== 'refund') {
      throw new AppError('proposal_rejected', 'Only a release or refund reserves escrow.', 409);
    }
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query<{ confirmed: string }>(
        'SELECT confirmed_funded_cents::text AS confirmed FROM trades WHERE id = $1 FOR UPDATE',
        [input.tradeId],
      );
      if ((locked.rowCount ?? 0) === 0) {
        throw new AppError('trade_not_found', 'Trade not found', 404);
      }
      const proposals = await safesRepo.listProposalsForTrade(input.tradeId, client);
      if (proposals.some((proposal) => proposal.milestoneId === input.milestoneId && proposalReservesEscrow(proposal))) {
        throw new AppError('escrow_reserved', 'This milestone already has an open release or refund proposal.', 409);
      }
      const scale = 10n ** BigInt(input.decimals - 2);
      const base = BigInt(input.amountBase);
      if (base % scale !== 0n) {
        throw new AppError('amount_invalid', 'The proposal amount is not a whole number of cents.', 400);
      }
      const sums = await tradeEscrowRepo.sums(input.tradeId, client);
      const confirmed = BigInt(String(locked.rows[0]?.confirmed ?? '0').split('.')[0] || '0');
      if (!settlementReservationFits({
        confirmedFundedCents: confirmed,
        settledOutCents: sums.settledOutCents,
        reservedCents: openSettlementReservedCents(proposals, null),
        nextCents: base / scale,
      })) {
        throw new AppError(
          'escrow_reserved',
          'Open release and refund proposals cannot exceed the confirmed escrow balance.',
          409,
        );
      }
      const created = await safesRepo.insertProposal(input, client);
      await client.query('COMMIT');
      return created;
    } catch (error) {
      await client.query('ROLLBACK');
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === '23505') {
        throw new AppError('escrow_reserved', 'This milestone already has an open release or refund proposal.', 409);
      }
      throw error;
    } finally {
      client.release();
    }
  },

  async flagForReconciliation(input: {
    tradeId: string;
    proposalId: string;
    chain: string;
    txHash: string;
    logIndex: number | null;
    fromAddress: string | null;
    toAddress: string | null;
  }): Promise<void> {
    const client = await getPool().connect();
    let flagged = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM trades WHERE id = $1 FOR UPDATE', [input.tradeId]);
      flagged = await tradeEscrowRepo.flagUnmatched(client, {
        tradeId: input.tradeId,
        proposalId: input.proposalId,
        chain: input.chain,
        txHash: input.txHash,
        logIndex: input.logIndex ?? -1,
        fromAddress: input.fromAddress,
        toAddress: input.toAddress,
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (!flagged) return;
    await workspacesRepo.insertActivity(
      input.tradeId,
      'An unexpected on-chain transfer is flagged for reconciliation. It was not booked as escrow funding, a release, or a refund.',
    );
  },

  async invalidateOpen(tradeId: string, keepTermsVersionId: string | null, reason: string): Promise<void> {
    const ids = await safesRepo.invalidateOpenTradeProposals(tradeId, keepTermsVersionId);
    if (ids.length === 0) return;
    await workspacesRepo.insertActivity(tradeId, reason);
  },
};

export function settlementError(decision: { action: string; reason?: string }): void {
  if (decision.action === 'refuse' || decision.action === 'invalidate') {
    throw new AppError('proposal_rejected', decision.reason ?? 'Rheza will not use this proposal.', 409);
  }
}
