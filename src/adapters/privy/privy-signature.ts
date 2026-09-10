/**
 * Privy authorization signatures.
 *
 * Privy requires a P-256 ECDSA signature over an RFC 8785 canonicalised JSON
 * payload, sent in the `privy-authorization-signature` header, for requests
 * that act on an owned wallet.
 *
 * We canonicalise ourselves rather than pulling in a dependency, and the
 * canonicaliser refuses anything whose RFC 8785 form could differ from
 * `JSON.stringify` — non-integer numbers above all. A signature computed over a
 * subtly different string fails at Privy with an opaque error, so it is far
 * better to fail here, loudly, at the point the payload is built.
 */
import { createPrivateKey, sign } from 'node:crypto';

import { AdapterError } from '../adapter.types.js';

const AUTHORIZATION_KEY_PREFIX = 'wallet-auth:';

export type SignableMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface AuthorizationSignatureInput {
  readonly method: SignableMethod;
  /** Full URL exactly as sent, with no trailing slash. */
  readonly url: string;
  readonly body: unknown;
  /** Only `privy-` prefixed headers, never auth or content-type headers. */
  readonly privyHeaders: Readonly<Record<string, string>>;
  /** `wallet-auth:`-prefixed base64 PKCS#8 P-256 key. */
  readonly authorizationKey: string;
}

function fail(message: string): never {
  throw new AdapterError(message, 'privy', 'authorization_signature_error');
}

/**
 * RFC 8785 canonical JSON for the subset we send: objects with sorted keys,
 * arrays, strings, booleans, null and safe integers.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isInteger(value)) {
        fail(
          'Cannot canonicalize a non-integer number: RFC 8785 number formatting differs from JSON.stringify, so the signature would not match',
        );
      }
      if (!Number.isSafeInteger(value)) {
        fail('Cannot canonicalize a number outside the safe integer range');
      }
      return String(value);
    case 'bigint':
      fail('Cannot canonicalize a bigint: serialise amounts to strings first');
    case 'undefined':
      fail('Cannot canonicalize undefined: omit the key instead');
    case 'object':
      break;
    default:
      fail(`Cannot canonicalize a value of type ${typeof value}`);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalizeJson(entry)).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, entryValue]) => entryValue !== undefined,
  );
  // RFC 8785 sorts by UTF-16 code unit, which is what the default sort does.
  entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  const serialised = entries.map(
    ([key, entryValue]) => `${JSON.stringify(key)}:${canonicalizeJson(entryValue)}`,
  );
  return `{${serialised.join(',')}}`;
}

/** The exact payload Privy signs, exposed so tests can assert on it. */
export function buildSignaturePayload(
  input: Omit<AuthorizationSignatureInput, 'authorizationKey'>,
): Record<string, unknown> {
  if (input.url.endsWith('/')) {
    fail('Signature URL must not have a trailing slash');
  }

  const privyHeaders = Object.fromEntries(
    Object.entries(input.privyHeaders).filter(([key]) => key.startsWith('privy-')),
  );

  if (!privyHeaders['privy-app-id']) {
    fail('Signature payload requires the privy-app-id header');
  }

  return {
    version: 1,
    method: input.method,
    url: input.url,
    body: input.body,
    headers: privyHeaders,
  };
}

function toPrivateKeyObject(authorizationKey: string) {
  const base64Key = authorizationKey.startsWith(AUTHORIZATION_KEY_PREFIX)
    ? authorizationKey.slice(AUTHORIZATION_KEY_PREFIX.length)
    : authorizationKey;

  const pem = `-----BEGIN PRIVATE KEY-----\n${base64Key}\n-----END PRIVATE KEY-----`;

  try {
    return createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    // Deliberately does not include the key material in the message.
    fail('Privy authorization key is not a valid PKCS#8 private key');
  }
}

export function buildAuthorizationSignature(input: AuthorizationSignatureInput): string {
  const payload = buildSignaturePayload(input);
  const serialised = canonicalizeJson(payload);
  const privateKey = toPrivateKeyObject(input.authorizationKey);
  return sign('sha256', Buffer.from(serialised, 'utf8'), privateKey).toString('base64');
}
