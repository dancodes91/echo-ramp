/**
 * Envelope encryption for integrator API secrets at rest.
 *
 * Format: `enc:v1:<iv>:<ciphertext>:<tag>` (base64url). AES-256-GCM with a
 * key derived from `INTEGRATOR_SECRET_KEK` when set, otherwise
 * `HMAC_SECRET_SALT`. Values without the prefix are treated as legacy
 * plaintext so existing stub databases keep authenticating until rotated.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { config } from '../config/index.js';

const ENVELOPE_PREFIX = 'enc:v1';
const IV_BYTES = 12;

function kekBytes(): Buffer {
  const material = config.INTEGRATOR_SECRET_KEK ?? config.HMAC_SECRET_SALT;
  return createHash('sha256').update(material).digest();
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(`${ENVELOPE_PREFIX}:`);
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', kekBytes(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    ENVELOPE_PREFIX,
    iv.toString('base64url'),
    ciphertext.toString('base64url'),
    tag.toString('base64url'),
  ].join(':');
}

export function decryptSecret(stored: string): string {
  if (!isEncryptedSecret(stored)) {
    return stored;
  }

  const parts = stored.split(':');
  const iv = parts[2];
  const ciphertext = parts[3];
  const tag = parts[4];
  if (!iv || !ciphertext || !tag || parts.length !== 5) {
    throw new Error('Malformed secret envelope');
  }

  const decipher = createDecipheriv('aes-256-gcm', kekBytes(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
