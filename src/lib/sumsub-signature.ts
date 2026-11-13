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

/**
 * Values Sumsub sends in X-Payload-Digest-Alg. HMAC_SHA1_HEX is deprecated by Sumsub
 * and only appears on legacy webhooks, so it is rejected rather than accepted.
 */
const SUMSUB_DIGEST_ALGORITHMS: Record<string, 'sha256' | 'sha512'> = {
  HMAC_SHA256_HEX: 'sha256',
  HMAC_SHA512_HEX: 'sha512',
};

/** Sumsub's dashboard default when a webhook is created. */
export const SUMSUB_DEFAULT_DIGEST_ALGORITHM = 'HMAC_SHA256_HEX';

/**
 * Sumsub webhook digest — HMAC of the raw body with the per-webhook secret key,
 * hex digest in X-Payload-Digest, algorithm in X-Payload-Digest-Alg.
 */
export function verifySumsubWebhookDigest(
  webhookSecret: string,
  rawBody: string,
  digest: string | undefined,
  algorithm: string | undefined = SUMSUB_DEFAULT_DIGEST_ALGORITHM,
): boolean {
  if (!digest) {
    return false;
  }

  const hashName = SUMSUB_DIGEST_ALGORITHMS[algorithm.trim().toUpperCase()];
  if (!hashName) {
    return false;
  }

  const expected = createHmac(hashName, webhookSecret).update(rawBody).digest('hex');

  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(digest, 'hex'));
  } catch {
    // Malformed or wrong-length hex in the header is a failed verification, not a crash.
    return false;
  }
}
