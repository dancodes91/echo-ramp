import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  buildAuthorizationSignature,
  buildSignaturePayload,
  canonicalizeJson,
} from '../../src/adapters/privy/privy-signature.js';
import { AdapterError } from '../../src/adapters/adapter.types.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const authorizationKey = `wallet-auth:${privateKey
  .export({ type: 'pkcs8', format: 'der' })
  .toString('base64')}`;

describe('canonicalizeJson', () => {
  it('sorts object keys and drops whitespace', () => {
    expect(canonicalizeJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it('sorts nested objects too', () => {
    expect(canonicalizeJson({ outer: { z: 'z', a: 'a' }, first: true })).toBe(
      '{"first":true,"outer":{"a":"a","z":"z"}}',
    );
  });

  it('preserves array order', () => {
    expect(canonicalizeJson({ list: [3, 1, 2] })).toBe('{"list":[3,1,2]}');
  });

  it('handles the primitives Privy payloads contain', () => {
    expect(canonicalizeJson(null)).toBe('null');
    expect(canonicalizeJson('a"b')).toBe('"a\\"b"');
    expect(canonicalizeJson(0)).toBe('0');
    expect(canonicalizeJson(-7)).toBe('-7');
  });

  it('omits undefined values instead of serialising them', () => {
    expect(canonicalizeJson({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(() => canonicalizeJson(undefined)).toThrow(AdapterError);
  });

  it('refuses values whose RFC 8785 form would differ from JSON.stringify', () => {
    // A wrong canonical string produces a signature Privy rejects with an
    // opaque error, so these must fail here instead.
    expect(() => canonicalizeJson({ amount: 1.5 })).toThrow(AdapterError);
    expect(() => canonicalizeJson({ amount: Number.NaN })).toThrow(AdapterError);
    expect(() => canonicalizeJson({ amount: 10n })).toThrow(AdapterError);
    expect(() => canonicalizeJson({ amount: Number.MAX_VALUE })).toThrow(AdapterError);
  });

  it('is stable regardless of key insertion order', () => {
    const first = canonicalizeJson({ a: 1, b: { c: 2, d: 3 } });
    const second = canonicalizeJson({ b: { d: 3, c: 2 }, a: 1 });
    expect(first).toBe(second);
  });
});

describe('buildSignaturePayload', () => {
  const base = {
    method: 'POST' as const,
    url: 'https://api.privy.io/v1/wallets/ext_wal_abc/transfer',
    body: { amount: '1000000' },
    privyHeaders: { 'privy-app-id': 'app-id' },
  };

  it('produces the version-1 payload Privy specifies', () => {
    expect(buildSignaturePayload(base)).toEqual({
      version: 1,
      method: 'POST',
      url: base.url,
      body: base.body,
      headers: { 'privy-app-id': 'app-id' },
    });
  });

  it('keeps privy- headers and discards everything else', () => {
    const payload = buildSignaturePayload({
      ...base,
      privyHeaders: {
        'privy-app-id': 'app-id',
        'privy-idempotency-key': 'key-1',
        'content-type': 'application/json',
        authorization: 'Basic secret',
      },
    });
    expect(payload.headers).toEqual({
      'privy-app-id': 'app-id',
      'privy-idempotency-key': 'key-1',
    });
  });

  it('requires the app id header', () => {
    expect(() => buildSignaturePayload({ ...base, privyHeaders: {} })).toThrow(AdapterError);
  });

  it('rejects a trailing slash, which would not match what is sent', () => {
    expect(() =>
      buildSignaturePayload({ ...base, url: 'https://api.privy.io/v1/wallets/' }),
    ).toThrow(AdapterError);
  });
});

describe('buildAuthorizationSignature', () => {
  const input = {
    method: 'POST' as const,
    url: 'https://api.privy.io/v1/wallets/ext_wal_abc/transfer',
    body: { asset: 'usdc', amount: '1000000' },
    privyHeaders: { 'privy-app-id': 'app-id' },
    authorizationKey,
  };

  it('signs the canonical payload with P-256 so Privy can verify it', () => {
    const signature = buildAuthorizationSignature(input);
    const canonical = canonicalizeJson(buildSignaturePayload(input));

    expect(
      verify('sha256', Buffer.from(canonical, 'utf8'), publicKey, Buffer.from(signature, 'base64')),
    ).toBe(true);
  });

  it('does not verify against a different payload', () => {
    const signature = buildAuthorizationSignature(input);
    const tampered = canonicalizeJson(
      buildSignaturePayload({ ...input, body: { asset: 'usdc', amount: '9000000' } }),
    );

    expect(
      verify('sha256', Buffer.from(tampered, 'utf8'), publicKey, Buffer.from(signature, 'base64')),
    ).toBe(false);
  });

  it('accepts a key without the wallet-auth prefix', () => {
    expect(() =>
      buildAuthorizationSignature({
        ...input,
        authorizationKey: authorizationKey.replace('wallet-auth:', ''),
      }),
    ).not.toThrow();
  });

  it('reports an unusable key without echoing it', () => {
    try {
      buildAuthorizationSignature({ ...input, authorizationKey: 'wallet-auth:not-a-key' });
      expect.unreachable('expected an AdapterError');
    } catch (error) {
      expect(error).toBeInstanceOf(AdapterError);
      expect((error as AdapterError).message).not.toContain('not-a-key');
    }
  });
});
