import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertTimeLimitedVirtualAccount,
  mapHoneycoinStatus,
  moneyFromHoneycoinJson,
  parseHoneycoinWebhook,
  rateFromHoneycoinJson,
  serializeInstruction,
  toHoneycoinJsonAmount,
  verifyHoneycoinWebhook,
  webhookEventId,
} from '../../src/adapters/honeycoin/honeycoin-map.js';
import { evmSendInstruction, mobileMoneyInstruction } from '../../src/adapters/honeycoin/honeycoin-map.js';
import { CHAIN_BASE } from '../../src/lib/chains.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementStatus } from '../../src/types/index.js';

describe('honeycoin mapping', () => {
  it('converts Honeycoin JSON numbers at the boundary without using floats in domain maths', () => {
    const fiat = moneyFromHoneycoinJson(5000, 2, 'KES');
    expect(fiat?.base).toBe(500000n);
    expect(fiat?.decimals).toBe(2);
    expect(toHoneycoinJsonAmount(fiat!)).toBe(5000);

    const crypto = moneyFromHoneycoinJson('4.95', 6, 'USDC');
    expect(crypto?.base).toBe(4950000n);

    const rate = rateFromHoneycoinJson(0.00775193798, 'KES', 'USDC');
    expect(rate.from).toBe('KES');
    expect(rate.to).toBe('USDC');
    expect(rate.numerator > 0n).toBe(true);
    expect(rate.denominator > 0n).toBe(true);
  });

  it('rejects amounts that a JSON number cannot represent exactly', () => {
    const tooPrecise = moneyFromDecimalString('1111111111111111.11', 2, 'KES');
    expect(() => toHoneycoinJsonAmount(tooPrecise)).toThrow(/cannot represent this amount exactly/);
  });

  it('maps Honeycoin statuses onto the movement machine', () => {
    expect(mapHoneycoinStatus('successful').status).toBe(MovementStatus.Confirmed);
    expect(mapHoneycoinStatus('SUCCESSFUL').status).toBe(MovementStatus.Confirmed);
    expect(mapHoneycoinStatus('failed').status).toBe(MovementStatus.Failed);
    expect(mapHoneycoinStatus('expired').status).toBe(MovementStatus.Expired);
    expect(mapHoneycoinStatus('processing').status).toBe(MovementStatus.Submitted);
    expect(mapHoneycoinStatus('pending').status).toBe(MovementStatus.Pending);
  });

  it('verifies the shared webhook secret with a timing-safe compare', () => {
    const ok = verifyHoneycoinWebhook(
      { rawBody: '{}', headers: { 'x-webhook-signature': 'secret-value' } },
      'secret-value',
    );
    expect(ok.verified).toBe(true);
    const bad = verifyHoneycoinWebhook(
      { rawBody: '{}', headers: { 'x-webhook-signature': 'other-value' } },
      'secret-value',
    );
    expect(bad.verified).toBe(false);
    expect(bad.reason).toBe('signature_mismatch');
  });

  it('parses onramp and offramp webhook envelopes', () => {
    const onramp = parseHoneycoinWebhook({
      event: 'onramp_updated',
      data: {
        transactionId: 'tx_1',
        status: 'successful',
        type: 'onramp',
        externalReference: 'echo_1',
        txId: '0xabc',
      },
    });
    expect(onramp.kind).toBe('movement');
    if (onramp.kind === 'movement') {
      expect(onramp.status).toBe(MovementStatus.Confirmed);
      expect(onramp.ref.id).toBe('tx_1');
    }

    const offramp = parseHoneycoinWebhook({
      event: 'transaction_updated',
      data: {
        transactionId: 'tx_2',
        status: 'failed',
        type: 'offramp',
        refundTransactionHash: null,
      },
    });
    expect(offramp.kind).toBe('movement');
    if (offramp.kind === 'movement') {
      expect(offramp.status).toBe(MovementStatus.Failed);
    }

    expect(webhookEventId({ event: 'onramp_updated', data: { transactionId: 'tx_1', status: 'successful' } })).toBe(
      'onramp_updated:tx_1:successful',
    );
  });

  it('serialises payment instructions with decimal strings, not bigints', () => {
    const momo = serializeInstruction(
      mobileMoneyInstruction({
        amount: moneyFromDecimalString('5000', 2, 'KES'),
        phoneNumber: '254719624551',
        operator: 'mpesa',
        expiresAt: null,
      }),
    );
    expect(momo).toMatchObject({
      kind: 'mobile_money',
      amount: '5000.00',
      phone_number: '254719624551',
    });
    expect(JSON.stringify(momo).includes('bigint')).toBe(false);

    const send = serializeInstruction(
      evmSendInstruction({
        tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        to: '0x318aa0c46120bb214f7da0d53183d0b1c9be7047',
        amount: moneyFromDecimalString('50', 6, 'USDC'),
        expiresAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(send).toMatchObject({
      kind: 'evm_erc20',
      chain: CHAIN_BASE,
      amount: '50.000000',
      to: '0x318aa0c46120bb214f7da0d53183d0b1c9be7047',
    });
  });

  it('rejects a permanent Honeycoin virtual account', () => {
    expect(() => assertTimeLimitedVirtualAccount(true)).toThrow(/permanent virtual account/);
    expect(() => assertTimeLimitedVirtualAccount(false)).not.toThrow();
    expect(() => assertTimeLimitedVirtualAccount(undefined)).not.toThrow();
  });
});

describe('honeycoin webhook fail-closed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('refuses a missing webhook secret outside stub mode', async () => {
    vi.resetModules();
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    const { verifyHoneycoinWebhook: verify } = await import(
      '../../src/adapters/honeycoin/honeycoin-map.js'
    );
    expect(verify({ rawBody: '{}', headers: {} }, undefined)).toMatchObject({
      verified: false,
      reason: 'webhook_secret_missing',
    });
  });
});
