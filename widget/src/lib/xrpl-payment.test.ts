import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('xrpl', () => ({
  Client: class {
    connect = vi.fn();
    disconnect = vi.fn();
    autofill = vi.fn(async (tx: unknown) => tx);
    getXrpBalance = vi.fn();
    request = vi.fn();
  },
  encodeForSigning: (tx: unknown) => `ENCODED:${JSON.stringify(tx)}`,
}));

import {
  buildRlusdPayment,
  buildRlusdTrustSet,
  formatIssuedAmount,
  hasSufficientIouBalance,
  normalizeCurrency,
  resolveWidgetXrplConfig,
  RLUSD_CURRENCY_HEX,
  RLUSD_ISSUER_TESTNET,
} from './xrpl-payment.js';

describe('xrpl-payment helpers', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('formats issued amounts without trailing zeros', () => {
    expect(formatIssuedAmount('100.00000000')).toBe('100');
    expect(formatIssuedAmount('10.50')).toBe('10.5');
    expect(formatIssuedAmount('0.1000')).toBe('0.1');
  });

  it('checks IOU balance against the transfer amount', () => {
    expect(hasSufficientIouBalance('100', '100.00000000')).toBe(true);
    expect(hasSufficientIouBalance('50', '100')).toBe(false);
    expect(hasSufficientIouBalance('0', '10')).toBe(false);
  });

  it('builds an RLUSD Payment with SigningPubKey and issued Amount', () => {
    const payment = buildRlusdPayment({
      account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      publicKey: 'EDABCD',
      destination: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      amount: '10',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
      destinationTag: 42,
      memo: 'echo-order',
    });

    expect(payment.TransactionType).toBe('Payment');
    expect(payment.Account).toBe('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh');
    expect(payment.Destination).toBe('rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe');
    expect(payment.SigningPubKey).toBe('EDABCD');
    expect(payment.DestinationTag).toBe(42);
    expect(payment.Amount).toEqual({
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
      value: '10',
    });
    expect(payment.Memos?.[0]?.Memo?.MemoData).toMatch(/^[0-9A-F]+$/);
  });

  it('builds a TrustSet for the RLUSD issuer', () => {
    const trust = buildRlusdTrustSet({
      account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      publicKey: 'EDABCD',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });

    expect(trust.TransactionType).toBe('TrustSet');
    expect(trust.LimitAmount).toEqual({
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
      value: '1000000000',
    });
  });

  it('normalizes ASCII RLUSD to the padded hex form', () => {
    expect(normalizeCurrency('RLUSD')).toBe(RLUSD_CURRENCY_HEX);
    expect(normalizeCurrency(RLUSD_CURRENCY_HEX)).toBe(RLUSD_CURRENCY_HEX);
  });

  it('fails closed on mainnet without an issuer', () => {
    expect(() =>
      resolveWidgetXrplConfig({
        network: 'mainnet',
        issuer: '',
        currency: RLUSD_CURRENCY_HEX,
      }),
    ).toThrow(/issuer is required on mainnet/i);
  });

  it('defaults to a testnet issuer when issuer is omitted', () => {
    const cfg = resolveWidgetXrplConfig({
      network: 'testnet',
      faucetEnabled: false,
    });
    expect(cfg.issuer.startsWith('r')).toBe(true);
    expect(cfg.issuer.length).toBeGreaterThan(24);
    expect(cfg.faucetEnabled).toBe(false);
  });

  it('enables faucet only when requested off mainnet', () => {
    expect(
      resolveWidgetXrplConfig({ network: 'testnet', faucetEnabled: true }).faucetEnabled,
    ).toBe(true);
    expect(
      resolveWidgetXrplConfig({
        network: 'mainnet',
        issuer: RLUSD_ISSUER_TESTNET,
        faucetEnabled: true,
      }).faucetEnabled,
    ).toBe(false);
  });
});
