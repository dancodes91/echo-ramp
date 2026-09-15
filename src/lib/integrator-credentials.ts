import { randomBytes } from 'node:crypto';

import { hashApiKey } from './crypto.js';

const KEY_PREFIX = 'echo_ak_';
const SECRET_PREFIX = 'echo_as_';
const KEY_RANDOM_BYTES = 16;
const SECRET_RANDOM_BYTES = 24;
/** Shown in ops lists — enough to recognise a key, not enough to authenticate. */
const PREFIX_LENGTH = 12;

export interface IntegratorCredentialPair {
  readonly apiKey: string;
  readonly apiSecret: string;
  readonly apiKeyHash: string;
  readonly apiKeyPrefix: string;
}

export function apiKeyPrefix(apiKey: string): string {
  return apiKey.slice(0, PREFIX_LENGTH);
}

export function generateIntegratorCredentials(): IntegratorCredentialPair {
  const apiKey = `${KEY_PREFIX}${randomBytes(KEY_RANDOM_BYTES).toString('hex')}`;
  const apiSecret = `${SECRET_PREFIX}${randomBytes(SECRET_RANDOM_BYTES).toString('hex')}`;
  return {
    apiKey,
    apiSecret,
    apiKeyHash: hashApiKey(apiKey),
    apiKeyPrefix: apiKeyPrefix(apiKey),
  };
}
