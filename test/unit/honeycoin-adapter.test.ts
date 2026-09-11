import { afterEach, describe, expect, it } from 'vitest';

import {
  getHoneycoinAdapter,
  resetHoneycoinAdapter,
  stubSettleHoneycoin,
} from '../../src/adapters/honeycoin/honeycoin.adapter.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementDirection, MovementStatus } from '../../src/types/index.js';

describe('Honeycoin adapter (stub)', () => {
  afterEach(() => {
    resetHoneycoinAdapter();
  });

  it('quotes on-ramp fiat to USDC with an exact rational rate', async () => {
    const adapter = getHoneycoinAdapter();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'KES',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('1000', 2, 'KES'),
      method: 'momo',
      countryCode: 'KE',
    });
    expect(quote.fiatAmount.base).toBe(100000n);
    expect(quote.cryptoAmount.asset).toBe('USDC');
    expect(quote.cryptoAmount.base > 0n).toBe(true);
    expect(quote.rate.from).toBe('KES');
    expect(quote.rate.to).toBe('USDC');
    expect(quote.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects USDT on Base', async () => {
    const adapter = getHoneycoinAdapter();
    await expect(
      adapter.quote({
        direction: MovementDirection.FiatToCrypto,
        fiatCurrency: 'KES',
        crypto: { asset: 'USDT', decimals: 6, chain: CHAIN_BASE },
        fiatAmount: moneyFromDecimalString('1000', 2, 'KES'),
      }),
    ).rejects.toThrow(/USDC-only/);
  });

  it('creates a momo on-ramp and a one-shot bank instruction', async () => {
    const adapter = getHoneycoinAdapter();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'KES',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('5000', 2, 'KES'),
      method: 'bank',
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.FiatToCrypto,
      subject: { provider: 'honeycoin', id: 'user' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_bank_1',
      idempotencyKey: '11111111-1111-1111-1111-111111111111',
      chargeDetails: { email: 'user@example.com' },
    });
    expect(movement.status).toBe(MovementStatus.Pending);
    expect(movement.instruction?.kind).toBe('bank_transfer');
    if (movement.instruction?.kind === 'bank_transfer') {
      expect(movement.instruction.reusable).toBe(false);
    }
  });

  it('creates an off-ramp with an exact evm_erc20 instruction', async () => {
    const adapter = getHoneycoinAdapter();
    const crypto = moneyFromDecimalString('50', 6, 'USDC');
    const quote = await adapter.quote({
      direction: MovementDirection.CryptoToFiat,
      fiatCurrency: 'KES',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      cryptoAmount: crypto,
      method: 'momo',
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.CryptoToFiat,
      subject: { provider: 'honeycoin', id: 'user' },
      refundAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_off_1',
      idempotencyKey: '22222222-2222-2222-2222-222222222222',
      payoutMethod: {
        accountName: 'Jane Doe',
        accountNumber: '254712345678',
        code: 'mpesa',
      },
    });
    expect(movement.instruction?.kind).toBe('evm_erc20');
    if (movement.instruction?.kind === 'evm_erc20') {
      expect(movement.instruction.amount.base).toBe(crypto.base);
      expect(movement.instruction.to.toLowerCase()).toBe('0x318aa0c46120bb214f7da0d53183d0b1c9be7047');
    }
    expect(movement.refundTxHash).toBeNull();

    stubSettleHoneycoin(movement.ref.id, 'successful', '0xabc');
    const refreshed = await adapter.getMovement(movement.ref);
    expect(refreshed.status).toBe(MovementStatus.Confirmed);
    expect(refreshed.txHash).toBe('0xabc');
  });
});
