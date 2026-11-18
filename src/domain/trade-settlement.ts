import { getAddress } from 'viem';

import { centsToTokenBase } from './safe-escrow.js';

export type TradeProposalReview =
  | { action: 'ignore' }
  | { action: 'allow' }
  | { action: 'refuse'; reason: string }
  | { action: 'invalidate'; reason: string };

export function sameAddress(left: string, right: string): boolean {
  return getAddress(left) === getAddress(right);
}

export function ownersMatchSigners(
  owners: readonly string[],
  threshold: number,
  signers: { importerOwner: string; exporterOwner: string; thirdOwner: string },
): boolean {
  if (threshold !== 2 || owners.length !== 3) return false;
  const expected = [signers.importerOwner, signers.exporterOwner, signers.thirdOwner]
    .map((owner) => getAddress(owner).toLowerCase())
    .sort();
  const actual = owners.map((owner) => getAddress(owner).toLowerCase()).sort();
  return expected.every((owner, index) => owner === actual[index]);
}

export function reviewTradeProposal(input: {
  kind: string;
  tradeId: string | null;
  termsVersionId: string | null;
  milestoneId: string | null;
  recipient: string;
  amountBase: string;
  decimals: number;
  trade: {
    commercialPhase: string;
    effectiveTermsVersionId: string | null;
    usdCents: string;
    confirmedFundedCents: string;
  } | null;
  milestone: { tradeId: string; usdCents: string } | null;
  tradeSafe: { address: string; owners: string[]; threshold: number; deploymentStatus: string } | null;
  signers: { importerOwner: string; exporterOwner: string; thirdOwner: string } | null;
  importerTreasury: string | null;
  exporterTreasury: string | null;
}): TradeProposalReview {
  if (!input.tradeId) return { action: 'ignore' };
  if (!input.trade || !input.tradeSafe || !input.signers) {
    return { action: 'invalidate', reason: 'This proposal is no longer tied to an open trade Safe.' };
  }
  if (!input.termsVersionId || input.termsVersionId !== input.trade.effectiveTermsVersionId) {
    return {
      action: 'invalidate',
      reason: 'Rheza will not sign or execute this proposal. The effective terms have changed. This is not an on-chain cancellation.',
    };
  }
  if (input.trade.commercialPhase === 'frozen' && (input.kind === 'release' || input.kind === 'refund')) {
    return {
      action: 'invalidate',
      reason: 'Rheza will not sign or execute a release or refund while the trade is frozen. This is not an on-chain cancellation.',
    };
  }
  if (input.tradeSafe.deploymentStatus !== 'deployed') {
    return { action: 'refuse', reason: 'The trade Safe is not deployed, so this cannot be signed or executed yet.' };
  }
  if (!ownersMatchSigners(input.tradeSafe.owners, input.tradeSafe.threshold, input.signers)) {
    return {
      action: 'invalidate',
      reason: 'The deployed Safe owners or threshold do not match the authorized trade signers.',
    };
  }
  if (input.kind === 'funding') {
    if (!sameAddress(input.recipient, input.tradeSafe.address)) {
      return { action: 'invalidate', reason: 'Funding is paid only to the deployed trade Safe.' };
    }
    return { action: 'allow' };
  }
  if (input.kind !== 'release' && input.kind !== 'refund') {
    return { action: 'ignore' };
  }
  const confirmed = BigInt(input.trade.confirmedFundedCents.split('.')[0] || '0');
  const tradeCents = BigInt(input.trade.usdCents.split('.')[0] || '0');
  if (confirmed < tradeCents) {
    return {
      action: 'invalidate',
      reason: 'A release or refund waits for a confirmed transfer into the deployed trade Safe.',
    };
  }
  if (!input.milestoneId || !input.milestone || input.milestone.tradeId !== input.tradeId) {
    return { action: 'invalidate', reason: 'The milestone on this proposal is not part of the trade.' };
  }
  const expected = centsToTokenBase(BigInt(input.milestone.usdCents.split('.')[0] || '0'), input.decimals);
  if (BigInt(input.amountBase) !== expected) {
    return { action: 'invalidate', reason: 'The proposal amount does not match the milestone on the effective terms.' };
  }
  const treasury = input.kind === 'release' ? input.exporterTreasury : input.importerTreasury;
  if (!treasury || !sameAddress(input.recipient, treasury)) {
    return {
      action: 'invalidate',
      reason: input.kind === 'release'
        ? 'A release is paid only to the exporter treasury.'
        : 'A refund is paid only to the importer treasury.',
    };
  }
  return { action: 'allow' };
}

const OPEN_SETTLEMENT = new Set(['proposed', 'signed', 'submitted', 'pending_reconciliation']);

export function proposalReservesEscrow(proposal: {
  kind: string;
  status: string;
  settlementAppliedAt: Date | null;
}): boolean {
  if (proposal.kind !== 'release' && proposal.kind !== 'refund') return false;
  if (OPEN_SETTLEMENT.has(proposal.status)) return true;
  return (proposal.status === 'confirmed' || proposal.status === 'replaced') && proposal.settlementAppliedAt === null;
}

export function openSettlementReservedCents(
  proposals: Array<{
    id: string;
    kind: string;
    status: string;
    amountBase: string;
    decimals: number;
    settlementAppliedAt: Date | null;
  }>,
  excludingProposalId: string | null,
): bigint {
  let reserved = 0n;
  for (const proposal of proposals) {
    if (proposal.id === excludingProposalId || !proposalReservesEscrow(proposal)) continue;
    const scale = 10n ** BigInt(proposal.decimals - 2);
    const base = BigInt(proposal.amountBase);
    if (base % scale !== 0n) continue;
    reserved += base / scale;
  }
  return reserved;
}

export function settlementReservationFits(input: {
  confirmedFundedCents: bigint;
  settledOutCents: bigint;
  reservedCents: bigint;
  nextCents: bigint;
}): boolean {
  return input.settledOutCents + input.reservedCents + input.nextCents <= input.confirmedFundedCents;
}

/**
 * Addresses that may fund a trade Safe directly: the importer's registered
 * trade signer wallet and the importer treasury Safe. A wallet the exporter or
 * the third signer controls never counts as importer funding.
 */
export function directFundingSources(input: {
  importerOwner: string | null;
  importerTreasury: string | null;
}): string[] {
  return [input.importerOwner, input.importerTreasury]
    .filter((address): address is string => Boolean(address))
    .map((address) => getAddress(address));
}

export type DirectFundingDecision =
  | { effect: 'fund'; addCents: bigint }
  | { effect: 'unmatched'; addCents: 0n; reason: string };

/**
 * Decides whether one confirmed ERC-20 log from a wallet funds the trade.
 * A log that breaks a rule stays on the ledger as unmatched; it never changes
 * the escrow balance.
 */
export function directFundingEffect(input: {
  fromAddress: string;
  recipient: string;
  tokenAddress: string;
  amountBase: bigint;
  decimals: number;
  expectedToken: string;
  tradeSafeAddress: string;
  allowedSources: readonly string[];
  tradeCents: bigint;
  confirmedFundedCents: bigint;
}): DirectFundingDecision {
  const unmatched = (reason: string): DirectFundingDecision => ({ effect: 'unmatched', addCents: 0n, reason });
  if (getAddress(input.tokenAddress) !== getAddress(input.expectedToken)) {
    return unmatched('The transfer is not in the trade settlement token.');
  }
  if (!sameAddress(input.recipient, input.tradeSafeAddress)) {
    return unmatched('The transfer did not go to the deployed trade Safe.');
  }
  if (!input.allowedSources.some((source) => sameAddress(source, input.fromAddress))) {
    return unmatched('The transfer did not come from the importer signer wallet or the importer treasury.');
  }
  if (input.decimals < 2) return unmatched('The token cannot represent USD cents exactly.');
  const scale = 10n ** BigInt(input.decimals - 2);
  if (input.amountBase <= 0n || input.amountBase % scale !== 0n) {
    return unmatched('The transfer is not a whole number of cents.');
  }
  const cents = input.amountBase / scale;
  if (input.confirmedFundedCents + cents > input.tradeCents) {
    return unmatched('The transfer would fund more than the effective terms.');
  }
  return { effect: 'fund', addCents: cents };
}

export function confirmedSettlement(input: {
  status: string;
  confirmationsMet: boolean;
  kind: string;
  recipient: string;
  fromAddress: string | null;
  amountBase: bigint;
  decimals: number;
  tokenAddress: string;
  expectedToken: string;
  tradeSafeAddress: string;
  exporterTreasury: string | null;
  importerTreasury: string | null;
  milestoneCents: bigint | null;
  tradeCents: bigint;
  confirmedFundedCents: bigint;
  settledOutCents: bigint;
}): { effect: 'none' | 'fund' | 'release' | 'refund' | 'unmatched'; addCents: bigint } {
  if (input.status !== 'confirmed' && input.status !== 'replaced') return { effect: 'none', addCents: 0n };
  if (!input.confirmationsMet) return { effect: 'none', addCents: 0n };
  if (getAddress(input.tokenAddress) !== getAddress(input.expectedToken)) {
    return { effect: 'unmatched', addCents: 0n };
  }
  const scale = 10n ** BigInt(input.decimals - 2);
  if (input.amountBase % scale !== 0n) return { effect: 'unmatched', addCents: 0n };
  const cents = input.amountBase / scale;
  const fromMatches = (expected: string | null): boolean =>
    Boolean(expected && input.fromAddress && sameAddress(input.fromAddress, expected));
  if (input.kind === 'funding' && sameAddress(input.recipient, input.tradeSafeAddress)) {
    if (!fromMatches(input.importerTreasury)) return { effect: 'unmatched', addCents: 0n };
    if (input.confirmedFundedCents + cents > input.tradeCents) return { effect: 'unmatched', addCents: 0n };
    return { effect: 'fund', addCents: cents };
  }
  const fits = input.settledOutCents + cents <= input.confirmedFundedCents;
  if (input.kind === 'release' && input.exporterTreasury && sameAddress(input.recipient, input.exporterTreasury)) {
    if (!fromMatches(input.tradeSafeAddress)) return { effect: 'unmatched', addCents: 0n };
    if (input.milestoneCents === null || cents !== input.milestoneCents) return { effect: 'unmatched', addCents: 0n };
    if (input.confirmedFundedCents < input.tradeCents || !fits) return { effect: 'unmatched', addCents: 0n };
    return { effect: 'release', addCents: cents };
  }
  if (input.kind === 'refund' && input.importerTreasury && sameAddress(input.recipient, input.importerTreasury)) {
    if (!fromMatches(input.tradeSafeAddress)) return { effect: 'unmatched', addCents: 0n };
    if (input.milestoneCents === null || cents !== input.milestoneCents) return { effect: 'unmatched', addCents: 0n };
    if (input.confirmedFundedCents < input.tradeCents || !fits) return { effect: 'unmatched', addCents: 0n };
    return { effect: 'refund', addCents: cents };
  }
  return { effect: 'unmatched', addCents: 0n };
}
