import { afterEach, describe, expect, it } from 'vitest';

import {
  getOnmetaAdapter,
  resetOnmetaAdapter,
} from '../../src/adapters/onmeta/onmeta.adapter.js';
import { BUY_QUOTE_TTL_MS, SELL_QUOTE_TTL_MS } from '../../src/adapters/onmeta/onmeta-map.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementDirection, MovementStatus } from '../../src/types/index.js';

describe('OnMeta adapter (stub)', () => {
  afterEach(() => {
    resetOnmetaAdapter();
  });

  it('quotes INR to USDC with a 60-second TTL', async () => {
    const adapter = getOnmetaAdapter();
    const before = Date.now();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('500', 2, 'INR'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
      method: 'INR_UPI',
    });
    expect(quote.fiatAmount.base).toBe(50000n);
    expect(quote.cryptoAmount.asset).toBe('USDC');
    expect(quote.cryptoAmount.base > 0n).toBe(true);
    expect(quote.expiresAt.getTime()).toBeGreaterThanOrEqual(before + BUY_QUOTE_TTL_MS - 50);
    expect(quote.expiresAt.getTime()).toBeLessThanOrEqual(before + BUY_QUOTE_TTL_MS + 250);
  });

  it('quotes USDC to INR with a 30-second TTL', async () => {
    const adapter = getOnmetaAdapter();
    const before = Date.now();
    const quote = await adapter.quote({
      direction: MovementDirection.CryptoToFiat,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      cryptoAmount: moneyFromDecimalString('10', 6, 'USDC'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
    });
    expect(quote.expiresAt.getTime()).toBeGreaterThanOrEqual(before + SELL_QUOTE_TTL_MS - 50);
    expect(quote.expiresAt.getTime()).toBeLessThanOrEqual(before + SELL_QUOTE_TTL_MS + 250);
  });

  it('rejects USDT on Base', async () => {
    const adapter = getOnmetaAdapter();
    await expect(
      adapter.quote({
        direction: MovementDirection.FiatToCrypto,
        fiatCurrency: 'INR',
        crypto: { asset: 'USDT', decimals: 6, chain: CHAIN_BASE },
        fiatAmount: moneyFromDecimalString('500', 2, 'INR'),
        subject: { provider: 'onmeta', id: 'user@example.com' },
      }),
    ).rejects.toThrow(/USDC-only/);
  });

  it('creates an on-ramp with a UPI instruction that requires a UTR', async () => {
    const adapter = getOnmetaAdapter();
    await adapter.linkUpi('user@example.com', { upiId: 'user@okaxis' });
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('500', 2, 'INR'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
      method: 'INR_UPI',
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.FiatToCrypto,
      subject: { provider: 'onmeta', id: 'user@example.com' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_om_on_1',
      idempotencyKey: '11111111-1111-1111-1111-111111111111',
    });
    expect(movement.status).toBe(MovementStatus.Pending);
    expect(movement.instruction?.kind).toBe('upi');
    if (movement.instruction?.kind === 'upi') {
      expect(movement.instruction.requiresUtr).toBe(true);
      expect(movement.instruction.upiCode).toBe('onmeta@stub');
    }
  });

  it('creates an off-ramp with an evm send instruction', async () => {
    const adapter = getOnmetaAdapter();
    await adapter.linkBank('user@example.com', {
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
    });
    const quote = await adapter.quote({
      direction: MovementDirection.CryptoToFiat,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      cryptoAmount: moneyFromDecimalString('10', 6, 'USDC'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.CryptoToFiat,
      subject: { provider: 'onmeta', id: 'user@example.com' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      refundAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_om_off_1',
      idempotencyKey: '22222222-2222-2222-2222-222222222222',
    });
    expect(movement.status).toBe(MovementStatus.Pending);
    expect(movement.instruction?.kind).toBe('evm_erc20');
    if (movement.instruction?.kind === 'evm_erc20') {
      expect(movement.instruction.to.startsWith('0x')).toBe(true);
      expect(movement.instruction.amount.asset).toBe('USDC');
    }
  });

  it('refuses on-ramp create until a SUCCESS UPI exists', async () => {
    const adapter = getOnmetaAdapter();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('500', 2, 'INR'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
      method: 'INR_UPI',
    });
    await expect(
      adapter.createMovement({
        quote,
        direction: MovementDirection.FiatToCrypto,
        subject: { provider: 'onmeta', id: 'user@example.com' },
        destinationAddress: '0x1111111111111111111111111111111111111111',
        externalReference: 'echo_om_on_bare',
        idempotencyKey: '33333333-3333-3333-3333-333333333333',
      }),
    ).rejects.toThrow(/penny-drop SUCCESS/);
  });

  it('does not re-POST a UTR once OnMeta has already accepted it', async () => {
    const adapter = getOnmetaAdapter();
    await adapter.linkUpi('user@example.com', { upiId: 'user@okaxis' });
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'INR',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('500', 2, 'INR'),
      subject: { provider: 'onmeta', id: 'user@example.com' },
      method: 'INR_UPI',
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.FiatToCrypto,
      subject: { provider: 'onmeta', id: 'user@example.com' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_om_utr_once',
      idempotencyKey: '44444444-4444-4444-4444-444444444444',
    });
    const first = await adapter.attachUserPayment({
      ref: movement.ref,
      paymentReference: 'UTR123456',
    });
    const second = await adapter.attachUserPayment({
      ref: movement.ref,
      paymentReference: 'UTR999999',
    });
    expect(first.providerStatus).toBe('fiatReceived');
    expect(second.providerStatus).toBe('fiatReceived');
    expect(second.status).toBe(first.status);
  });
});
