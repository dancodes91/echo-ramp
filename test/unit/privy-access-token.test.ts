import { SignJWT, exportSPKI, generateKeyPair } from 'jose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const APP_ID = 'clztest0000app0id';
const DID = 'did:privy:clztest0000user0id';

let privateKey: CryptoKey;
let verificationKey: string;

async function signToken(
  overrides: {
    audience?: string;
    issuer?: string;
    subject?: string;
    expiresIn?: string;
    sessionId?: string | null;
  } = {},
): Promise<string> {
  const builder = new SignJWT(
    overrides.sessionId === null ? {} : { sid: overrides.sessionId ?? 'session-1' },
  )
    .setProtectedHeader({ alg: 'ES256' })
    .setSubject(overrides.subject ?? DID)
    .setIssuer(overrides.issuer ?? 'privy.io')
    .setAudience(overrides.audience ?? APP_ID)
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? '1h');
  return builder.sign(privateKey);
}

/** Loads the verifier with a fresh config snapshot from the stubbed env. */
async function loadVerifier() {
  return import('../../src/adapters/privy/privy-access-token.js');
}

beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  privateKey = pair.privateKey as CryptoKey;
  verificationKey = await exportSPKI(pair.publicKey as CryptoKey);
});

describe('verifyPrivyAccessToken', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  function configureVerifier(key = verificationKey): void {
    vi.stubEnv('PRIVY_APP_ID', APP_ID);
    vi.stubEnv('PRIVY_VERIFICATION_KEY', key);
  }

  it('returns the DID and session id from a valid token', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();

    const claims = await verifyPrivyAccessToken(await signToken());
    expect(claims.did).toBe(DID);
    expect(claims.privySessionId).toBe('session-1');
    expect(claims.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('tolerates a token with no session claim', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();

    const claims = await verifyPrivyAccessToken(await signToken({ sessionId: null }));
    expect(claims.privySessionId).toBeNull();
  });

  it('accepts a verification key given as bare base64 or with escaped newlines', async () => {
    const bare = verificationKey
      .replace('-----BEGIN PUBLIC KEY-----', '')
      .replace('-----END PUBLIC KEY-----', '')
      .replace(/\s+/g, '');
    configureVerifier(bare);
    const bareVerifier = await loadVerifier();
    await expect(bareVerifier.verifyPrivyAccessToken(await signToken())).resolves.toMatchObject({
      did: DID,
    });

    vi.resetModules();
    configureVerifier(verificationKey.replace(/\n/g, '\\n'));
    const escapedVerifier = await loadVerifier();
    await expect(escapedVerifier.verifyPrivyAccessToken(await signToken())).resolves.toMatchObject({
      did: DID,
    });
  });

  it('rejects a token issued for another Privy app', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { UnauthorizedError } = await import('../../src/errors/app.error.js');

    await expect(verifyPrivyAccessToken(await signToken({ audience: 'other-app' }))).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it('rejects a token from another issuer', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { UnauthorizedError } = await import('../../src/errors/app.error.js');

    await expect(
      verifyPrivyAccessToken(await signToken({ issuer: 'evil.example' })),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('rejects an expired token', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { UnauthorizedError } = await import('../../src/errors/app.error.js');

    await expect(verifyPrivyAccessToken(await signToken({ expiresIn: '-1s' }))).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it('rejects a token signed by a key we do not trust', async () => {
    const other = await generateKeyPair('ES256', { extractable: true });
    configureVerifier(await exportSPKI(other.publicKey as CryptoKey));
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { UnauthorizedError } = await import('../../src/errors/app.error.js');

    await expect(verifyPrivyAccessToken(await signToken())).rejects.toThrow(UnauthorizedError);
  });

  it('rejects a token with no subject', async () => {
    configureVerifier();
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { UnauthorizedError } = await import('../../src/errors/app.error.js');

    const token = await new SignJWT({ sid: 'session-1' })
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer('privy.io')
      .setAudience(APP_ID)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);

    await expect(verifyPrivyAccessToken(token)).rejects.toThrow(UnauthorizedError);
  });

  it('distinguishes our misconfiguration from the user being unauthenticated', async () => {
    vi.stubEnv('PRIVY_APP_ID', APP_ID);
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { ConfigurationError } = await import('../../src/errors/configuration.error.js');

    await expect(verifyPrivyAccessToken(await signToken())).rejects.toThrow(ConfigurationError);
  });

  it('rejects a malformed verification key as configuration, not as a bad token', async () => {
    configureVerifier('not-a-key');
    const { verifyPrivyAccessToken } = await loadVerifier();
    const { ConfigurationError } = await import('../../src/errors/configuration.error.js');

    await expect(verifyPrivyAccessToken(await signToken())).rejects.toThrow(ConfigurationError);
  });
});
