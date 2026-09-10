/**
 * Privy delivers webhooks through Svix. We verify the signature ourselves so
 * the HTTP client stays SDK-free and the secret never leaves this module.
 *
 * signed_content = `${svix-id}.${svix-timestamp}.${rawBody}`
 * secret = base64 payload after the `whsec_` prefix
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

import { config } from '../../config/index.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import type { WebhookRequest, WebhookVerification } from '../contracts/common.js';

const MAX_AGE_MS = 5 * 60 * 1000;

function headerValue(
  headers: WebhookRequest['headers'],
  name: string,
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) {
    return direct[0];
  }
  return direct;
}

function decodeSecret(secret: string): Buffer {
  const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  return Buffer.from(raw, 'base64');
}

function signaturesFrom(header: string): string[] {
  return header
    .split(' ')
    .map((part) => {
      const [version, value] = part.split(',', 2);
      return version === 'v1' ? value : undefined;
    })
    .filter((value): value is string => Boolean(value));
}

export function extractPrivyEventId(headers: WebhookRequest['headers']): string | null {
  return headerValue(headers, 'svix-id') ?? headerValue(headers, 'webhook-id') ?? null;
}

export function verifyPrivyWebhook(
  input: WebhookRequest,
  secret = config.PRIVY_WEBHOOK_SECRET,
): WebhookVerification {
  if (!secret) {
    if (isStubMode()) {
      return { verified: true };
    }
    return { verified: false, reason: 'missing_webhook_secret' };
  }

  const id = headerValue(input.headers, 'svix-id');
  const timestamp = headerValue(input.headers, 'svix-timestamp');
  const signatureHeader = headerValue(input.headers, 'svix-signature');
  if (!id || !timestamp || !signatureHeader) {
    return { verified: false, reason: 'missing_svix_headers' };
  }

  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > MAX_AGE_MS) {
    return { verified: false, reason: 'stale_timestamp' };
  }

  const expected = createHmac('sha256', decodeSecret(secret))
    .update(`${id}.${timestamp}.${input.rawBody}`)
    .digest('base64');
  const expectedBytes = Buffer.from(expected);

  for (const candidate of signaturesFrom(signatureHeader)) {
    const actual = Buffer.from(candidate);
    if (actual.length === expectedBytes.length && timingSafeEqual(actual, expectedBytes)) {
      return { verified: true };
    }
  }
  return { verified: false, reason: 'invalid_signature' };
}

export function signPrivyWebhook(input: {
  readonly id: string;
  readonly timestamp: string;
  readonly rawBody: string;
  readonly secret: string;
}): string {
  const signature = createHmac('sha256', decodeSecret(input.secret))
    .update(`${input.id}.${input.timestamp}.${input.rawBody}`)
    .digest('base64');
  return `v1,${signature}`;
}
