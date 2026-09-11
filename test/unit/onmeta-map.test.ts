import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  mapOnmetaKyc,
  mapOnmetaStatus,
  onmetaTxHashAlreadyAccepted,
  onmetaUtrAlreadyAccepted,
  isOnmetaInstrumentVerified,
  parseOnmetaWebhook,
  requireOnmetaAsset,
  serializeOnmetaInstruction,
  toOnmetaJsonAmount,
  upiInstruction,
  verifyOnmetaWebhook,
  webhookEventId,
} from '../../src/adapters/onmeta/onmeta-map.js';
import { moneyFromDecimalString } from '../../src/domain/money.js';
import { MovementDirection, MovementStatus, VerificationStatus } from '../../src/types/index.js';

describe('onmeta mapping', () => {
  it('maps on-ramp and off-ramp statuses onto the movement machine', () => {
    expect(mapOnmetaStatus('fiatPending', MovementDirection.FiatToCrypto).status).toBe(
      MovementStatus.Pending,
    );
    expect(mapOnmetaStatus('fiatReceived', MovementDirection.FiatToCrypto).status).toBe(
      MovementStatus.Submitted,
    );
    expect(mapOnmetaStatus('completed', MovementDirection.FiatToCrypto).status).toBe(
      MovementStatus.Confirmed,
    );
    expect(mapOnmetaStatus('expired').status).toBe(MovementStatus.Expired);
    expect(mapOnmetaStatus('cancelled').status).toBe(MovementStatus.Cancelled);
    expect(mapOnmetaStatus('refunded').status).toBe(MovementStatus.Failed);
    expect(mapOnmetaStatus('cryptoInit', MovementDirection.CryptoToFiat).status).toBe(
      MovementStatus.Pending,
    );
    expect(mapOnmetaStatus('fiatPending', MovementDirection.CryptoToFiat).status).toBe(
      MovementStatus.Submitted,
    );
    expect(mapOnmetaStatus('fiatFailed', MovementDirection.CryptoToFiat).status).toBe(
      MovementStatus.Failed,
    );
    expect(onmetaUtrAlreadyAccepted('fiatPending')).toBe(false);
    expect(onmetaUtrAlreadyAccepted('fiatReceived')).toBe(true);
    expect(onmetaTxHashAlreadyAccepted('cryptoInit')).toBe(false);
    expect(onmetaTxHashAlreadyAccepted('fiatPending')).toBe(true);
    expect(isOnmetaInstrumentVerified('SUCCESS')).toBe(true);
    expect(isOnmetaInstrumentVerified('PENDING')).toBe(false);
  });

  it('maps KYC widget events', () => {
    expect(mapOnmetaKyc('KYCCompleted').status).toBe(VerificationStatus.Approved);
    expect(mapOnmetaKyc(undefined, 'true').status).toBe(VerificationStatus.Approved);
    expect(mapOnmetaKyc('KYCFailed').status).toBe(VerificationStatus.Rejected);
    expect(mapOnmetaKyc('KYCInit').status).toBe(VerificationStatus.InReview);
  });

  it('rejects USDT on Base', () => {
    expect(() => requireOnmetaAsset('USDT')).toThrow(/USDC-only/);
  });

  it('refuses JSON numbers that cannot represent the amount exactly', () => {
    const exact = moneyFromDecimalString('500.00', 2, 'INR');
    expect(toOnmetaJsonAmount(exact)).toBe(500);
    const tooPrecise = { base: 1n, decimals: 18, asset: 'USDC' };
    expect(() => toOnmetaJsonAmount(tooPrecise)).toThrow(/exactly/);
  });

  it('verifies HMAC over the raw body, not a re-stringified object', () => {
    const rawBody = '{"orderId":"om_1","status":"completed"}';
    const secret = 'client-secret';
    const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
    expect(
      verifyOnmetaWebhook({ rawBody, headers: { 'x-onmeta-signature': signature } }, secret),
    ).toEqual({ verified: true });

    const reshuffled = createHmac('sha256', secret)
      .update(JSON.stringify(JSON.parse(rawBody)))
      .digest('hex');
    if (reshuffled !== signature) {
      expect(
        verifyOnmetaWebhook({ rawBody, headers: { 'x-onmeta-signature': reshuffled } }, secret).verified,
      ).toBe(false);
    }
  });

  it('serialises a UPI instruction that requires a UTR', () => {
    const instruction = serializeOnmetaInstruction(
      upiInstruction({
        amount: moneyFromDecimalString('500.00', 2, 'INR'),
        upiCode: 'onmeta@okaxis',
        expiresAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(instruction).toMatchObject({
      kind: 'upi',
      amount: '500.00',
      requires_utr: true,
      upi_code: 'onmeta@okaxis',
    });
  });

  it('parses order and KYC webhook envelopes', () => {
    const order = parseOnmetaWebhook({
      eventType: 'onramp',
      orderId: 'om_1',
      status: 'completed',
      metaData: { echo_external_ref: 'echo_1' },
    });
    expect(order.kind).toBe('movement');
    if (order.kind === 'movement') {
      expect(order.ref.id).toBe('om_1');
      expect(order.status).toBe(MovementStatus.Confirmed);
      expect(order.externalReference).toBe('echo_1');
    }

    const kyc = parseOnmetaWebhook({
      eventName: 'KYCCompleted',
      email: 'user@example.com',
    });
    expect(kyc.kind).toBe('verification');
    if (kyc.kind === 'verification') {
      expect(kyc.subject.id).toBe('user@example.com');
      expect(kyc.status).toBe(VerificationStatus.Approved);
    }

    expect(webhookEventId({ orderId: 'om_1', status: 'completed' })).toBe('om_1:completed');
  });
});
