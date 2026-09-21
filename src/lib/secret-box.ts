/**
 * Envelope encryption for integrator API secrets at rest.
 *
 * Format: `echo1.<iv>.<tag>.<ciphertext>` (base64url, AES-256-GCM).
 * The KEK is INTEGRATOR_SECRET_KEK when set, otherwise HMAC_SECRET_SALT.
 * Legacy plaintext rows still decrypt as a pass-through so existing seeds
 * can be rotated instead of failing HMAC on first boot.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { config } from '../config/index.js';

const PREFIX = 'echo1';
const ALGO = 'aes-256-gcm';
const IV_LENGTH = 12;

function kekBytes(): Buffer {
  const material = config.INTEGRATOR_SECRET_KEK ?? config.HMAC_SECRET_SALT;
  return createHash('sha256').update(material).digest();
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(`${PREFIX}.`);
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGO, kekBytes(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(
    '.',
  );
}

export function decryptSecret(value: string): string {
  if (!isEncryptedSecret(value)) {
    return value;
  }

  const parts = value.split('.');
  if (parts.length !== 4 || !parts[1] || !parts[2] || !parts[3]) {
    throw new Error('Integrator secret envelope is malformed');
  }

  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = createDecipheriv(ALGO, kekBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
