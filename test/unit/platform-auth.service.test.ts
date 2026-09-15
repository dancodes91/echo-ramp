import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountStatus, AccountType, EndUserStatus } from '../../src/types/index.js';

const findByDid = vi.fn();
const link = vi.fn();
const findById = vi.fn();
const upsert = vi.fn();
const ensurePersonalAccount = vi.fn();
const listAccessible = vi.fn();
const requireIntegratorAccount = vi.fn();
const requireAccess = vi.fn();
const auditRecord = vi.fn();

vi.mock('../../src/db/repositories/privy-identities.repo.js', () => ({
  privyIdentitiesRepo: {
    findByDid: (...args: unknown[]) => findByDid(...args),
    link: (...args: unknown[]) => link(...args),
  },
}));

vi.mock('../../src/db/repositories/users.repo.js', () => ({
  usersRepo: {
    findById: (...args: unknown[]) => findById(...args),
    upsert: (...args: unknown[]) => upsert(...args),
  },
}));

vi.mock('../../src/services/account.service.js', () => ({
  accountService: {
    ensurePersonalAccount: (...args: unknown[]) => ensurePersonalAccount(...args),
    listAccessible: (...args: unknown[]) => listAccessible(...args),
    requireIntegratorAccount: (...args: unknown[]) => requireIntegratorAccount(...args),
    requireAccess: (...args: unknown[]) => requireAccess(...args),
  },
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: {
    record: (...args: unknown[]) => auditRecord(...args),
  },
}));

const PLATFORM_INTEGRATOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = randomUUID();
const ACCOUNT_ID = randomUUID();
const DID = 'did:privy:platform-user';

async function loadAuth() {
  vi.stubEnv('PLATFORM_INTEGRATOR_ID', PLATFORM_INTEGRATOR_ID);
  const [{ platformAuthService }, jwt] = await Promise.all([
    import('../../src/services/platform-auth.service.js'),
    import('../../src/lib/jwt.js'),
  ]);
  return { platformAuthService, ...jwt };
}

function user() {
  return {
    id: USER_ID,
    integratorId: PLATFORM_INTEGRATOR_ID,
    integratorUserId: DID,
    status: EndUserStatus.Active,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function account() {
  return {
    id: ACCOUNT_ID,
    type: AccountType.Personal,
    displayName: 'Personal',
    status: AccountStatus.Active,
    role: 'admin',
  };
}

describe('platformAuthService', () => {
  beforeEach(() => {
    vi.resetModules();
    findByDid.mockReset();
    link.mockReset();
    findById.mockReset();
    upsert.mockReset();
    ensurePersonalAccount.mockReset();
    listAccessible.mockReset();
    requireIntegratorAccount.mockReset();
    requireAccess.mockReset();
    auditRecord.mockReset();
    auditRecord.mockResolvedValue(null);
    findByDid.mockResolvedValue(null);
    upsert.mockResolvedValue(user());
    link.mockResolvedValue({ userId: USER_ID, privyDid: DID });
    ensurePersonalAccount.mockResolvedValue({ id: ACCOUNT_ID });
    listAccessible.mockResolvedValue([account()]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('exchanges a Privy DID for a platform JWT, not a ramp client_token', async () => {
    const { platformAuthService, isPlatformToken, verifyPlatformToken } = await loadAuth();
    const session = await platformAuthService.signIn({ privyDid: DID });

    expect(isPlatformToken(session.token)).toBe(true);
    await expect(verifyPlatformToken(session.token)).resolves.toEqual({
      userId: USER_ID,
      integratorId: PLATFORM_INTEGRATOR_ID,
      accountId: ACCOUNT_ID,
    });
    expect(upsert).toHaveBeenCalledWith({
      integratorId: PLATFORM_INTEGRATOR_ID,
      integratorUserId: DID,
    });
  });

  it('re-issues the token against another account after an access check', async () => {
    const { platformAuthService, verifyPlatformToken } = await loadAuth();
    const otherAccount = randomUUID();
    requireIntegratorAccount.mockResolvedValue(undefined);
    requireAccess.mockResolvedValue(undefined);
    listAccessible.mockResolvedValue([account(), { ...account(), id: otherAccount }]);

    const switched = await platformAuthService.switchAccount({
      userId: USER_ID,
      integratorId: PLATFORM_INTEGRATOR_ID,
      accountId: otherAccount,
    });

    expect(requireAccess).toHaveBeenCalled();
    await expect(verifyPlatformToken(switched.token)).resolves.toMatchObject({
      userId: USER_ID,
      accountId: otherAccount,
    });
  });
});
