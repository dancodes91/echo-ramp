import { createHmac, timingSafeEqual } from 'node:crypto';

/** Sumsub API request signing — HMAC SHA256 over ts + METHOD + path + body. */
export function signSumsubRequest(
  secretKey: string,
  method: string,
  path: string,
  body: string,
  timestamp: string,
): string {
  const payload = `${timestamp}${method.toUpperCase()}${path}${body}`;
  return createHmac('sha256', secretKey).update(payload).digest('hex');
}

/** Sumsub webhook digest — HMAC SHA256 of raw body, hex digest in X-Payload-Digest. */
export function verifySumsubWebhookDigest(
  secretKey: string,
  rawBody: string,
  digest: string | undefined,
): boolean {
  if (!digest) {
    return false;
  }

  const expected = createHmac('sha256', secretKey).update(rawBody).digest('hex');

  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(digest, 'hex'));
  } catch {
    return false;
  }
}
