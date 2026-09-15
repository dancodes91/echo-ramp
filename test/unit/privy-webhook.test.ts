import { afterEach, describe, expect, it, vi } from 'vitest';

import { signPrivyWebhook, verifyPrivyWebhook } from '../../src/adapters/privy/privy-webhook.js';

const SECRET = 'whsec_dGVzdC1wcml2eS13ZWJob29rLXNlY3JldA==';

describe('verifyPrivyWebhook', () => {
  it('accepts a fresh Svix signature', () => {
    const id = 'msg_1';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = '{"type":"user.kyc.updated"}';
    const signature = signPrivyWebhook({ id, timestamp, rawBody, secret: SECRET });

    expect(
      verifyPrivyWebhook(
        {
          rawBody,
          headers: {
            'svix-id': id,
            'svix-timestamp': timestamp,
            'svix-signature': signature,
          },
        },
        SECRET,
      ),
    ).toEqual({ verified: true });
  });

  it('rejects a stale timestamp', () => {
    const id = 'msg_2';
    const timestamp = String(Math.floor(Date.now() / 1000) - 20 * 60);
    const rawBody = '{"type":"user.kyc.updated"}';
    const signature = signPrivyWebhook({ id, timestamp, rawBody, secret: SECRET });

    expect(
      verifyPrivyWebhook(
        {
          rawBody,
          headers: {
            'svix-id': id,
            'svix-timestamp': timestamp,
            'svix-signature': signature,
          },
        },
        SECRET,
      ),
    ).toMatchObject({ verified: false, reason: 'stale_timestamp' });
  });

  it('rejects a tampered body', () => {
    const id = 'msg_3';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPrivyWebhook({
      id,
      timestamp,
      rawBody: '{"type":"user.kyc.updated"}',
      secret: SECRET,
    });

    expect(
      verifyPrivyWebhook(
        {
          rawBody: '{"type":"user.kyc.updated","evil":true}',
          headers: {
            'svix-id': id,
            'svix-timestamp': timestamp,
            'svix-signature': signature,
          },
        },
        SECRET,
      ),
    ).toMatchObject({ verified: false, reason: 'invalid_signature' });
  });
});

describe('privy webhook fail-closed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('refuses a missing Svix secret outside stub mode', async () => {
    vi.resetModules();
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('PRIVY_WEBHOOK_SECRET', '');
    const { verifyPrivyWebhook: verify } = await import('../../src/adapters/privy/privy-webhook.js');
    expect(verify({ rawBody: '{}', headers: {} })).toMatchObject({
      verified: false,
      reason: 'missing_webhook_secret',
    });
  });
});
