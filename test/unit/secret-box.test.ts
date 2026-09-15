import { describe, expect, it } from 'vitest';

import { decryptSecret, encryptSecret, isEncryptedSecret } from '../../src/lib/secret-box.js';

describe('secret-box', () => {
  it('round-trips a secret and does not store plaintext', () => {
    const stored = encryptSecret('echo_as_super-secret');
    expect(isEncryptedSecret(stored)).toBe(true);
    expect(stored).not.toContain('super-secret');
    expect(decryptSecret(stored)).toBe('echo_as_super-secret');
  });

  it('treats legacy unprefixed values as plaintext', () => {
    expect(decryptSecret('echo_dev_api_secret')).toBe('echo_dev_api_secret');
    expect(isEncryptedSecret('echo_dev_api_secret')).toBe(false);
  });

  it('refuses a truncated envelope', () => {
    expect(() => decryptSecret('enc:v1:aaaa')).toThrow(/Malformed/);
  });
});
