import { createHmac, timingSafeEqual } from 'node:crypto';

export function signWebhookPayload(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function verifyWebhookPayload(secret: string, body: string, signature: string): boolean {
  const expected = signWebhookPayload(secret, body);
  try {
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
