import { afterEach, describe, expect, it } from 'vitest';

import {
  getAveniaAdapter,
  resetAveniaAdapter,
} from '../../src/adapters/avenia/avenia.adapter.js';
import { QUOTE_TTL_MS, STUB_PERMIT_SPENDER } from '../../src/adapters/avenia/avenia-map.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementDirection, MovementStatus } from '../../src/types/index.js';

describe('Avenia adapter (stub)', () => {
  afterEach(() => {
    resetAveniaAdapter();
  });

  it('quotes BRL to USDC with a 15-second TTL', async () => {
    const adapter = getAveniaAdapter();
    const before = Date.now();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'BRL',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('110', 2, 'BRL'),
      subject: { provider: 'avenia', id: 'sub_1' },
    });
    expect(quote.fiatAmount.base).toBe(11000n);
    expect(quote.cryptoAmount.asset).toBe('USDC');
    expect(quote.cryptoAmount.base > 0n).toBe(true);
    expect(quote.expiresAt.getTime()).toBeGreaterThanOrEqual(before + QUOTE_TTL_MS - 50);
    expect(quote.expiresAt.getTime()).toBeLessThanOrEqual(before + QUOTE_TTL_MS + 250);
  });

  it('rejects USDT on Base', async () => {
    const adapter = getAveniaAdapter();
    await expect(
      adapter.quote({
        direction: MovementDirection.FiatToCrypto,
        fiatCurrency: 'BRL',
        crypto: { asset: 'USDT', decimals: 6, chain: CHAIN_BASE },
        fiatAmount: moneyFromDecimalString('100', 2, 'BRL'),
        subject: { provider: 'avenia', id: 'sub_1' },
      }),
    ).rejects.toThrow(/USDC-only/);
  });

  it('creates an on-ramp with a PIX brCode instruction', async () => {
    const adapter = getAveniaAdapter();
    const quote = await adapter.quote({
      direction: MovementDirection.FiatToCrypto,
      fiatCurrency: 'BRL',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      fiatAmount: moneyFromDecimalString('100', 2, 'BRL'),
      subject: { provider: 'avenia', id: 'sub_1' },
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.FiatToCrypto,
      subject: { provider: 'avenia', id: 'sub_1' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_av_on_1',
      idempotencyKey: '11111111-1111-1111-1111-111111111111',
    });
    expect(movement.status).toBe(MovementStatus.Pending);
    expect(movement.instruction?.kind).toBe('pix');
    if (movement.instruction?.kind === 'pix') {
      expect(movement.instruction.brCode.length).toBeGreaterThan(20);
    }
  });

  it('creates an off-ramp permit instruction when no signature is supplied', async () => {
    const adapter = getAveniaAdapter();
    const crypto = moneyFromDecimalString('20', 6, 'USDC');
    const quote = await adapter.quote({
      direction: MovementDirection.CryptoToFiat,
      fiatCurrency: 'BRL',
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      cryptoAmount: crypto,
      subject: { provider: 'avenia', id: 'sub_1' },
    });
    const movement = await adapter.createMovement({
      quote,
      direction: MovementDirection.CryptoToFiat,
      subject: { provider: 'avenia', id: 'sub_1' },
      destinationAddress: '0x1111111111111111111111111111111111111111',
      refundAddress: '0x1111111111111111111111111111111111111111',
      externalReference: 'echo_av_off_1',
      idempotencyKey: '22222222-2222-2222-2222-222222222222',
    });
    expect(movement.instruction?.kind).toBe('erc2612_permit');
    if (movement.instruction?.kind === 'erc2612_permit') {
      expect(movement.instruction.spender).toBe(STUB_PERMIT_SPENDER);
      expect(movement.instruction.amount.base).toBe(crypto.base);
    }
  });
});
