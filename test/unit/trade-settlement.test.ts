import { describe, expect, it } from 'vitest';

import { centsToTokenBase } from '../../src/domain/safe-escrow.js';
import {
  confirmedSettlement,
  openSettlementReservedCents,
  ownersMatchSigners,
  reviewTradeProposal,
  settlementReservationFits,
} from '../../src/domain/trade-settlement.js';

const SIGNERS = {
  importerOwner: '0x1111111111111111111111111111111111111111',
  exporterOwner: '0x2222222222222222222222222222222222222222',
  thirdOwner: '0x3333333333333333333333333333333333333333',
};
const SAFE = '0x4444444444444444444444444444444444444444';
const TREASURY = '0x5555555555555555555555555555555555555555';
const EXPORTER = '0x6666666666666666666666666666666666666666';
const TOKEN = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';

const trade = {
  commercialPhase: 'executing',
  effectiveTermsVersionId: 'version-2',
  usdCents: '18600000',
  confirmedFundedCents: '18600000',
};

describe('trade settlement decisions', () => {
  it('requires the deployed owners and threshold to match the trade signers', () => {
    expect(ownersMatchSigners([
      SIGNERS.importerOwner,
      SIGNERS.exporterOwner,
      SIGNERS.thirdOwner,
    ], 2, SIGNERS)).toBe(true);
    expect(ownersMatchSigners([SIGNERS.importerOwner, SIGNERS.exporterOwner, SIGNERS.thirdOwner], 1, SIGNERS)).toBe(false);
    const review = reviewTradeProposal({
      kind: 'release',
      tradeId: 'trade',
      termsVersionId: 'version-2',
      milestoneId: 'milestone',
      recipient: '0x5555555555555555555555555555555555555555',
      amountBase: centsToTokenBase(18600000n, 6).toString(),
      decimals: 6,
      trade,
      milestone: { tradeId: 'trade', usdCents: '18600000' },
      tradeSafe: {
        address: SAFE,
        owners: [SIGNERS.importerOwner, SIGNERS.exporterOwner, '0x9999999999999999999999999999999999999999'],
        threshold: 2,
        deploymentStatus: 'deployed',
      },
      signers: SIGNERS,
      importerTreasury: '0x5555555555555555555555555555555555555555',
      exporterTreasury: '0x6666666666666666666666666666666666666666',
    });
    expect(review.action).toBe('invalidate');
  });

  it('counts a transfer only after confirmations, a permitted source, and room in escrow', () => {
    const amount = centsToTokenBase(18600000n, 6);
    const base = {
      kind: 'funding',
      recipient: SAFE,
      fromAddress: TREASURY,
      amountBase: amount,
      decimals: 6,
      tokenAddress: TOKEN,
      expectedToken: TOKEN,
      tradeSafeAddress: SAFE,
      exporterTreasury: EXPORTER,
      importerTreasury: TREASURY,
      milestoneCents: null as bigint | null,
      tradeCents: 18600000n,
      confirmedFundedCents: 0n,
      settledOutCents: 0n,
    };
    expect(confirmedSettlement({ ...base, status: 'proposed', confirmationsMet: true }).effect).toBe('none');
    expect(confirmedSettlement({ ...base, status: 'signed', confirmationsMet: true }).effect).toBe('none');
    expect(confirmedSettlement({ ...base, status: 'submitted', confirmationsMet: true }).effect).toBe('none');
    expect(confirmedSettlement({ ...base, status: 'confirmed', confirmationsMet: false }).effect).toBe('none');
    expect(confirmedSettlement({
      ...base,
      status: 'confirmed',
      confirmationsMet: true,
      fromAddress: SAFE,
    }).effect).toBe('unmatched');
    expect(confirmedSettlement({
      ...base,
      status: 'confirmed',
      confirmationsMet: true,
      recipient: EXPORTER,
    }).effect).toBe('unmatched');
    expect(confirmedSettlement({ ...base, status: 'confirmed', confirmationsMet: true })).toEqual({
      effect: 'fund',
      addCents: 18600000n,
    });
    expect(confirmedSettlement({ ...base, status: 'replaced', confirmationsMet: true })).toEqual({
      effect: 'fund',
      addCents: 18600000n,
    });
    const release = confirmedSettlement({
      ...base,
      status: 'confirmed',
      confirmationsMet: true,
      kind: 'release',
      recipient: EXPORTER,
      fromAddress: SAFE,
      milestoneCents: 18600000n,
      confirmedFundedCents: 18600000n,
    });
    expect(release).toEqual({ effect: 'release', addCents: 18600000n });
    expect(confirmedSettlement({
      ...base,
      status: 'signed',
      confirmationsMet: true,
      kind: 'release',
      recipient: EXPORTER,
      fromAddress: SAFE,
      milestoneCents: 18600000n,
      confirmedFundedCents: 18600000n,
    }).effect).toBe('none');
    expect(confirmedSettlement({
      ...base,
      status: 'confirmed',
      confirmationsMet: true,
      kind: 'release',
      recipient: EXPORTER,
      fromAddress: SAFE,
      milestoneCents: 18600000n,
      confirmedFundedCents: 18600000n,
      settledOutCents: 18600000n,
    }).effect).toBe('unmatched');
    expect(settlementReservationFits({
      confirmedFundedCents: 100n,
      settledOutCents: 40n,
      reservedCents: 40n,
      nextCents: 20n,
    })).toBe(true);
    expect(settlementReservationFits({
      confirmedFundedCents: 100n,
      settledOutCents: 40n,
      reservedCents: 40n,
      nextCents: 21n,
    })).toBe(false);
    expect(openSettlementReservedCents([
      {
        id: 'open',
        kind: 'release',
        status: 'signed',
        amountBase: centsToTokenBase(25n, 6).toString(),
        decimals: 6,
        settlementAppliedAt: null,
      },
      {
        id: 'done',
        kind: 'refund',
        status: 'confirmed',
        amountBase: centsToTokenBase(10n, 6).toString(),
        decimals: 6,
        settlementAppliedAt: new Date(),
      },
    ], null)).toBe(25n);
  });

  it('invalidates a release whose terms version is no longer effective', () => {
    const review = reviewTradeProposal({
      kind: 'release',
      tradeId: 'trade',
      termsVersionId: 'version-1',
      milestoneId: 'milestone',
      recipient: '0x6666666666666666666666666666666666666666',
      amountBase: centsToTokenBase(18600000n, 6).toString(),
      decimals: 6,
      trade,
      milestone: { tradeId: 'trade', usdCents: '18600000' },
      tradeSafe: {
        address: SAFE,
        owners: [SIGNERS.importerOwner, SIGNERS.exporterOwner, SIGNERS.thirdOwner],
        threshold: 2,
        deploymentStatus: 'deployed',
      },
      signers: SIGNERS,
      importerTreasury: '0x5555555555555555555555555555555555555555',
      exporterTreasury: '0x6666666666666666666666666666666666666666',
    });
    expect(review.action).toBe('invalidate');
  });
});
