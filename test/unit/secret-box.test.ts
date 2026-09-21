import { describe, expect, it } from 'vitest';

import { decryptSecret, encryptSecret, isEncryptedSecret } from '../../src/lib/secret-box.js';
import {
  computeRequestSignature,
  hashApiKey,
  verifyRequestSignature,
} from '../../src/lib/crypto.js';

describe('secret-box', () => {
  it('round-trips a secret and marks the envelope', () => {
    const sealed = encryptSecret('echo_as_example');
    expect(isEncryptedSecret(sealed)).toBe(true);
    expect(sealed).not.toContain('echo_as_example');
    expect(decryptSecret(sealed)).toBe('echo_as_example');
  });

  it('passes through legacy plaintext so HMAC can still run until rotation', () => {
    expect(isEncryptedSecret('echo_dev_api_secret')).toBe(false);
    expect(decryptSecret('echo_dev_api_secret')).toBe('echo_dev_api_secret');
  });

  it('HMAC with the rotated secret succeeds and the old secret fails', () => {
    const oldKey = 'echo_ak_old_key_material';
    const newKey = 'echo_ak_new_key_material';
    const oldSecret = 'echo_as_old_secret';
    const newSecret = 'echo_as_new_secret';
    const sealed = encryptSecret(newSecret);
    const decrypted = decryptSecret(sealed);
    const timestamp = '1710000000000';
    const signature = computeRequestSignature(decrypted, 'POST', '/v1/server/sessions', timestamp, '{}');

    expect(hashApiKey(oldKey)).not.toBe(hashApiKey(newKey));
    expect(verifyRequestSignature(decrypted, 'POST', '/v1/server/sessions', timestamp, '{}', signature)).toBe(
      true,
    );
    expect(verifyRequestSignature(oldSecret, 'POST', '/v1/server/sessions', timestamp, '{}', signature)).toBe(
      false,
    );
  });
});
