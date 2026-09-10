import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  isPlatformToken,
  signClientToken,
  signPlatformToken,
  verifyClientToken,
  verifyPlatformToken,
} from '../../src/lib/jwt.js';

const userId = randomUUID();
const integratorId = randomUUID();
const accountId = randomUUID();

describe('platform tokens', () => {
  it('round-trips the user, integrator and active account', async () => {
    const token = await signPlatformToken({ userId, integratorId, accountId });
    expect(await verifyPlatformToken(token)).toEqual({ userId, integratorId, accountId });
  });

  it('is distinguishable from a ramp session token without verifying it', async () => {
    const platform = await signPlatformToken({ userId, integratorId, accountId });
    const session = await signClientToken({
      sessionId: randomUUID(),
      userId,
      integratorId,
      clientTokenVersion: 1,
    });

    expect(isPlatformToken(platform)).toBe(true);
    expect(isPlatformToken(session)).toBe(false);
    expect(isPlatformToken('not-a-token')).toBe(false);
    expect(isPlatformToken('')).toBe(false);
  });

  it('refuses to accept a ramp session token as a platform token', async () => {
    const session = await signClientToken({
      sessionId: randomUUID(),
      userId,
      integratorId,
      clientTokenVersion: 1,
    });

    await expect(verifyPlatformToken(session)).rejects.toThrow();
  });

  it('refuses to accept a platform token as a ramp session token', async () => {
    const platform = await signPlatformToken({ userId, integratorId, accountId });

    // The platform token has no sessionId, so the ramp path must not accept it.
    await expect(verifyClientToken(platform)).rejects.toThrow();
  });

  it('rejects a tampered account id', async () => {
    const token = await signPlatformToken({ userId, integratorId, accountId });
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    claims.account_id = randomUUID();
    const forged = [
      header,
      Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url'),
      signature,
    ].join('.');

    await expect(verifyPlatformToken(forged)).rejects.toThrow();
  });
});
