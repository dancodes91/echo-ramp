import { describe, expect, it } from 'vitest';

import {
  defaultRailForCurrency,
  fiatMoneyFromPrivy,
  mapDepositStage,
  mapPrivyAccountType,
  mapPrivyPaymentRail,
  maskIdentifier,
  onChainStepConfirmed,
  payoutRetryable,
  toPrivyAmount,
  toPrivyChain,
} from '../../src/adapters/privy/privy-fiat-map.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { MovementStatus } from '../../src/types/index.js';

describe('privy fiat mapping', () => {
  it('maps currencies and Privy rails onto Echo rails', () => {
    expect(defaultRailForCurrency('usd')).toBe('us_ach');
    expect(defaultRailForCurrency('EUR')).toBe('sepa');
    expect(mapPrivyPaymentRail('ach_push')).toBe('us_ach');
    expect(mapPrivyPaymentRail('wire')).toBe('us_wire');
    expect(mapPrivyPaymentRail('sepa')).toBe('sepa');
    expect(mapPrivyPaymentRail('faster_payments')).toBe('gbp_faster_payments');
    expect(mapPrivyAccountType('us')).toBe('us_ach');
    expect(mapPrivyAccountType('iban')).toBe('sepa');
  });

  it('converts Privy decimal strings at the boundary without floats', () => {
    const fiat = fiatMoneyFromPrivy('1970.00', 'usd');
    expect(fiat.base).toBe(197000n);
    expect(fiat.decimals).toBe(2);
    expect(fiat.asset).toBe('USD');
    expect(toPrivyAmount(fiat)).toBe('1970.00');
    expect(toPrivyChain(CHAIN_BASE)).toBe('base');
  });

  it('maps deposit stages onto the movement machine', () => {
    expect(mapDepositStage('started').status).toBe(MovementStatus.Submitted);
    expect(mapDepositStage('completed').status).toBe(MovementStatus.Confirmed);
    expect(mapDepositStage('failed').status).toBe(MovementStatus.Failed);
  });

  it('treats a confirmed on-chain payout step as non-retryable', () => {
    expect(
      onChainStepConfirmed([
        { type: 'evm_transaction', status: 'confirmed' },
        { type: 'fiat_settlement', status: 'failed' },
      ]),
    ).toBe(true);
    expect(payoutRetryable({ status: 'rejected', onChainConfirmed: false })).toBe(true);
    expect(payoutRetryable({ status: 'failed', onChainConfirmed: true })).toBe(false);
    expect(payoutRetryable({ status: 'succeeded', onChainConfirmed: true })).toBe(false);
    expect(maskIdentifier('7899')).toBe('····7899');
  });
});
