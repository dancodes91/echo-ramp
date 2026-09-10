import { beforeEach, describe, expect, it } from 'vitest';

import {
  getXrplMonitorAdapter,
  submitStubXrplTransaction,
} from '../../src/adapters/xrpl-monitor.adapter.js';
import { RLUSD_CURRENCY_HEX, RLUSD_ISSUER_TESTNET } from '../../src/lib/xrpl-rlusd.js';

describe('XrplMonitorAdapter', () => {
  const monitor = getXrplMonitorAdapter();
  const source = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
  const destination = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';

  beforeEach(() => {
    // Each submitStubXrplTransaction appends; tests use unique pairs via amounts.
  });

  it('rejects short hashes', async () => {
    const result = await monitor.verifyPayment({
      txHash: 'SHORT',
      sourceAddress: source,
      destinationAddress: destination,
      amount: '10',
    });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('invalid_tx_hash_format');
  });

  it('rejects INVALID-prefixed hashes', async () => {
    const result = await monitor.verifyPayment({
      txHash: 'INVALID_TX_HASH_00000000',
      sourceAddress: source,
      destinationAddress: destination,
      amount: '10',
    });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('transaction_not_found');
  });

  it('verifies a stub-ledger RLUSD payment', async () => {
    const hash = submitStubXrplTransaction({
      source,
      destination,
      amount: '25.5',
      asset: 'RLUSD',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
      destinationTag: 7,
    });

    const ok = await monitor.verifyPayment({
      txHash: hash,
      sourceAddress: source,
      destinationAddress: destination,
      amount: '25.5',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
      destinationTag: 7,
    });
    expect(ok.valid).toBe(true);

    const badAmount = await monitor.verifyPayment({
      txHash: hash,
      sourceAddress: source,
      destinationAddress: destination,
      amount: '99',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });
    expect(badAmount.valid).toBe(false);
    expect(badAmount.reason).toBe('amount_mismatch');
  });

  it('matches IOU amounts that only differ by trailing zeros', async () => {
    const hash = submitStubXrplTransaction({
      source,
      destination,
      amount: '25.50',
      asset: 'RLUSD',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });

    const ok = await monitor.verifyPayment({
      txHash: hash,
      sourceAddress: source,
      destinationAddress: destination,
      amount: '25.5',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });
    expect(ok.valid).toBe(true);
  });

  it('rejects IOU amounts that Number() would falsely equate past 2^53', async () => {
    const ledgerAmount = '9007199254740992';
    const hash = submitStubXrplTransaction({
      source,
      destination,
      amount: ledgerAmount,
      asset: 'RLUSD',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });

    // Float trap: Number(2^53) === Number(2^53+1).
    expect(Number(ledgerAmount) === Number('9007199254740993')).toBe(true);

    const mismatch = await monitor.verifyPayment({
      txHash: hash,
      sourceAddress: source,
      destinationAddress: destination,
      amount: '9007199254740993',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });
    expect(mismatch.valid).toBe(false);
    expect(mismatch.reason).toBe('amount_mismatch');
  });

  it('detects address mismatch on stub ledger', async () => {
    const hash = submitStubXrplTransaction({
      source,
      destination,
      amount: '1',
      asset: 'RLUSD',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });

    const result = await monitor.verifyPayment({
      txHash: hash,
      sourceAddress: source,
      destinationAddress: source, // valid address, but not the stub destination
      amount: '1',
      currency: RLUSD_CURRENCY_HEX,
      issuer: RLUSD_ISSUER_TESTNET,
    });
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('address_mismatch');
  });
});
