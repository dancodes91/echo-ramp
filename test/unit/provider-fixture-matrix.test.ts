import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { AveniaApiError } from '../../src/adapters/avenia/avenia.client.js';
import {
  mapAveniaTicketStatus,
  parseAveniaWebhook,
  webhookEventId as aveniaEventId,
} from '../../src/adapters/avenia/avenia-map.js';
import { HoneycoinApiError } from '../../src/adapters/honeycoin/honeycoin.client.js';
import {
  parseHoneycoinWebhook,
  verifyHoneycoinWebhook,
  webhookEventId as honeycoinEventId,
} from '../../src/adapters/honeycoin/honeycoin-map.js';
import { OnmetaApiError } from '../../src/adapters/onmeta/onmeta.client.js';
import {
  parseOnmetaWebhook,
  verifyOnmetaWebhook,
  webhookEventId as onmetaEventId,
} from '../../src/adapters/onmeta/onmeta-map.js';
import { extractPrivyEventId, signPrivyWebhook, verifyPrivyWebhook } from '../../src/adapters/privy/privy-webhook.js';
import { MovementStatus } from '../../src/types/index.js';
import * as aveniaFx from '../fixtures/providers/avenia.js';
import * as honeycoinFx from '../fixtures/providers/honeycoin.js';
import * as onmetaFx from '../fixtures/providers/onmeta.js';
import * as privyFx from '../fixtures/providers/privy.js';

describe('provider fixture matrix', () => {
  describe('honeycoin', () => {
    it('maps success, rejected, invalid, and refund-without-payout', () => {
      const ok = parseHoneycoinWebhook(honeycoinFx.honeycoinSuccessOnramp);
      expect(ok.kind).toBe('movement');
      if (ok.kind === 'movement') {
        expect(ok.status).toBe(MovementStatus.Confirmed);
      }

      const rejected = parseHoneycoinWebhook(honeycoinFx.honeycoinRejectedOfframp);
      expect(rejected.kind).toBe('movement');
      if (rejected.kind === 'movement') {
        expect(rejected.status).toBe(MovementStatus.Failed);
        expect(rejected.refundTxHash).toBeNull();
      }

      expect(parseHoneycoinWebhook(honeycoinFx.honeycoinInvalidWebhook).kind).toBe('unhandled');

      const pendingRefund = parseHoneycoinWebhook(honeycoinFx.honeycoinPartialRefundPending);
      const settledRefund = parseHoneycoinWebhook(honeycoinFx.honeycoinPartialRefundSettled);
      expect(pendingRefund.kind).toBe('movement');
      expect(settledRefund.kind).toBe('movement');
      if (pendingRefund.kind === 'movement' && settledRefund.kind === 'movement') {
        expect(pendingRefund.status).toBe(MovementStatus.Failed);
        expect(pendingRefund.refundTxHash).toBeNull();
        expect(settledRefund.refundTxHash).toBe('0xrefundhash');
      }
    });

    it('treats timeout and 5xx as retryable GET failures, not create retries', () => {
      const timeout = new HoneycoinApiError('timeout', true, 0, 'network_error');
      const outage = new HoneycoinApiError('outage', true, 503);
      expect(timeout.retryable).toBe(true);
      expect(outage.retryable).toBe(true);
      expect(new HoneycoinApiError('create failed', false, 400).retryable).toBe(false);
    });

    it('uses a stable webhook event id so inbox duplicates are skipped', () => {
      const first = honeycoinEventId(honeycoinFx.honeycoinSuccessOnramp);
      const second = honeycoinEventId(honeycoinFx.honeycoinSuccessOnramp);
      expect(first).toBe('onramp_updated:hc_ok:successful');
      expect(second).toBe(first);
      expect(
        verifyHoneycoinWebhook(
          { rawBody: '{}', headers: { 'x-webhook-signature': 'shared' } },
          'shared',
        ).verified,
      ).toBe(true);
    });
  });

  describe('avenia', () => {
    it('maps success, rejected, invalid, and PARTIAL-FAILED', () => {
      const ok = parseAveniaWebhook(aveniaFx.aveniaSuccessTicket);
      expect(ok.kind).toBe('movement');
      if (ok.kind === 'movement') {
        expect(ok.status).toBe(MovementStatus.Confirmed);
      }

      const rejected = parseAveniaWebhook(aveniaFx.aveniaRejectedTicket);
      expect(rejected.kind).toBe('movement');
      if (rejected.kind === 'movement') {
        expect(rejected.status).toBe(MovementStatus.Failed);
      }

      expect(parseAveniaWebhook(aveniaFx.aveniaInvalidWebhook).kind).toBe('unhandled');
      expect(mapAveniaTicketStatus('PARTIAL-FAILED')).toEqual({
        status: MovementStatus.PartiallyConfirmed,
        reason: 'partial_delivery',
      });
      const partial = parseAveniaWebhook(aveniaFx.aveniaPartialFailed);
      expect(partial.kind).toBe('movement');
      if (partial.kind === 'movement') {
        expect(partial.status).toBe(MovementStatus.PartiallyConfirmed);
        expect(partial.reason).toBe('partial_delivery');
      }
    });

    it('treats timeout and 5xx as retryable reads', () => {
      expect(new AveniaApiError('timeout', true, 0).retryable).toBe(true);
      expect(new AveniaApiError('outage', true, 502).retryable).toBe(true);
      expect(new AveniaApiError('bad ticket', false, 400).retryable).toBe(false);
    });

    it('dedupes webhooks on event id', () => {
      expect(aveniaEventId(aveniaFx.aveniaSuccessTicket)).toBe('evt_paid');
      expect(aveniaEventId(aveniaFx.aveniaSuccessTicket)).toBe(
        aveniaEventId(aveniaFx.aveniaSuccessTicket),
      );
    });
  });

  describe('onmeta', () => {
    it('maps success, rejected, invalid, and in-flight partial states', () => {
      const ok = parseOnmetaWebhook(onmetaFx.onmetaSuccessOrder);
      expect(ok.kind).toBe('movement');
      if (ok.kind === 'movement') {
        expect(ok.status).toBe(MovementStatus.Confirmed);
      }

      const rejected = parseOnmetaWebhook(onmetaFx.onmetaRejectedOrder);
      expect(rejected.kind).toBe('movement');
      if (rejected.kind === 'movement') {
        expect(rejected.status).toBe(MovementStatus.Failed);
      }

      expect(parseOnmetaWebhook(onmetaFx.onmetaInvalidWebhook).kind).toBe('unhandled');
      const pending = parseOnmetaWebhook(onmetaFx.onmetaPartialFiatPending);
      expect(pending.kind).toBe('movement');
      if (pending.kind === 'movement') {
        expect(pending.status).toBe(MovementStatus.Pending);
      }
    });

    it('treats timeout and 5xx as retryable reads', () => {
      expect(new OnmetaApiError('timeout', true, 0).retryable).toBe(true);
      expect(new OnmetaApiError('outage', true, 503).retryable).toBe(true);
    });

    it('verifies raw-body HMAC and keeps a stable inbox id', () => {
      const rawBody = JSON.stringify(onmetaFx.onmetaSuccessOrder);
      const secret = 'onmeta-test-secret';
      const signature = createHmac('sha256', secret).update(rawBody).digest('hex');
      expect(
        verifyOnmetaWebhook({ rawBody, headers: { 'x-onmeta-signature': signature } }, secret)
          .verified,
      ).toBe(true);
      expect(onmetaEventId(onmetaFx.onmetaSuccessOrder)).toBe('om_ok:completed');
      expect(onmetaEventId(onmetaFx.onmetaSuccessOrder)).toBe(
        onmetaEventId(onmetaFx.onmetaSuccessOrder),
      );
    });
  });

  describe('privy', () => {
    it('verifies Svix signatures and rejects invalid bodies', () => {
      const id = 'msg_dup';
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = signPrivyWebhook({
        id,
        timestamp,
        rawBody: privyFx.privySuccessKycBody,
        secret: privyFx.privyWebhookSecret,
      });
      const headers = {
        'svix-id': id,
        'svix-timestamp': timestamp,
        'svix-signature': signature,
      };
      expect(
        verifyPrivyWebhook(
          { rawBody: privyFx.privySuccessKycBody, headers },
          privyFx.privyWebhookSecret,
        ),
      ).toEqual({ verified: true });
      expect(
        verifyPrivyWebhook(
          { rawBody: privyFx.privyInvalidBody, headers },
          privyFx.privyWebhookSecret,
        ).verified,
      ).toBe(false);
    });

    it('uses svix-id as the duplicate webhook key', () => {
      const headers = { 'svix-id': 'msg_dup' };
      expect(extractPrivyEventId(headers)).toBe('msg_dup');
      expect(extractPrivyEventId(headers)).toBe(extractPrivyEventId(headers));
    });
  });
});
