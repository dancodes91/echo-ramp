import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppError, UnauthorizedError } from '../../src/errors/app.error.js';

const findByUserId = vi.fn();
const findByDid = vi.fn();
const link = vi.fn();
const verifyPrivyAccessToken = vi.fn();
const auditRecord = vi.fn();

vi.mock('../../src/db/repositories/privy-identities.repo.js', () => ({
  privyIdentitiesRepo: {
    findByUserId: (...args: unknown[]) => findByUserId(...args),
    findByDid: (...args: unknown[]) => findByDid(...args),
    link: (...args: unknown[]) => link(...args),
  },
}));

vi.mock('../../src/adapters/privy/privy-access-token.js', () => ({
  verifyPrivyAccessToken: (...args: unknown[]) => verifyPrivyAccessToken(...args),
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: {
    record: (...args: unknown[]) => auditRecord(...args),
  },
}));

const { sessionPrivyLinkService, requireRampSession } = await import(
  '../../src/services/session-privy-link.service.js'
);

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const DID = 'did:privy:embed-user';

function identity(userId: string, privyDid: string) {
  return {
    id: 'id-1',
    userId,
    privyDid,
    privyUserId: null,
    kycStatus: 'not_started',
    subjectType: 'individual',
    capabilities: {},
    providerSnapshot: {},
    kycUpdatedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('sessionPrivyLinkService', () => {
  beforeEach(() => {
    findByUserId.mockReset();
    findByDid.mockReset();
    link.mockReset();
    verifyPrivyAccessToken.mockReset();
    auditRecord.mockReset();
    verifyPrivyAccessToken.mockResolvedValue({
      did: DID,
      privySessionId: 'sid',
      issuedAt: new Date(),
      expiresAt: new Date(),
    });
    auditRecord.mockResolvedValue(null);
  });

  it('links a free DID to the session user', async () => {
    findByUserId.mockResolvedValue(null);
    findByDid.mockResolvedValue(null);
    link.mockResolvedValue(identity(USER_ID, DID));

    const result = await sessionPrivyLinkService.link({
      userId: USER_ID,
      sessionId: SESSION_ID,
      privyAccessToken: 'privy-access-token-value',
    });

    expect(result).toEqual({ userId: USER_ID, privyDid: DID, linked: true });
    expect(link).toHaveBeenCalledWith({ userId: USER_ID, privyDid: DID });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'session.privy_linked', actorId: USER_ID }),
    );
  });

  it('is idempotent when the same DID is already linked', async () => {
    findByUserId.mockResolvedValue(identity(USER_ID, DID));
    findByDid.mockResolvedValue(identity(USER_ID, DID));

    const result = await sessionPrivyLinkService.link({
      userId: USER_ID,
      sessionId: SESSION_ID,
      privyAccessToken: 'privy-access-token-value',
    });

    expect(result.linked).toBe(false);
    expect(link).not.toHaveBeenCalled();
  });

  it('rejects a DID that already belongs to another user', async () => {
    findByUserId.mockResolvedValue(null);
    findByDid.mockResolvedValue(identity(OTHER_USER, DID));

    await expect(
      sessionPrivyLinkService.link({
        userId: USER_ID,
        sessionId: SESSION_ID,
        privyAccessToken: 'privy-access-token-value',
      }),
    ).rejects.toMatchObject({ code: 'identity_conflict', statusCode: 409 });
    expect(link).not.toHaveBeenCalled();
  });

  it('rejects a second DID for a user that is already bound', async () => {
    findByUserId.mockResolvedValue(identity(USER_ID, 'did:privy:other'));
    findByDid.mockResolvedValue(null);

    await expect(
      sessionPrivyLinkService.link({
        userId: USER_ID,
        sessionId: SESSION_ID,
        privyAccessToken: 'privy-access-token-value',
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(link).not.toHaveBeenCalled();
  });
});

describe('requireRampSession', () => {
  it('rejects platform-token callers with no ramp session', () => {
    expect(() => requireRampSession(undefined)).toThrow(UnauthorizedError);
  });

  it('returns the ramp session when present', () => {
    expect(requireRampSession({ sessionId: SESSION_ID, userId: USER_ID })).toEqual({
      sessionId: SESSION_ID,
      userId: USER_ID,
    });
  });
});
