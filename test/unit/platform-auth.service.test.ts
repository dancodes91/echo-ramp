import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountAccessRole, AccountStatus, AccountType, EndUserStatus } from '../../src/types/index.js';

const findByDid = vi.fn();
const findById = vi.fn();
const upsert = vi.fn();
const link = vi.fn();
const ensurePersonalAccount = vi.fn();
const listAccessible = vi.fn();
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
  },
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: {
    record: (...args: unknown[]) => auditRecord(...args),
  },
}));

const PLATFORM_INTEGRATOR_ID = '11111111-1111-4111-8111-111111111111';

describe('platformAuthService.signIn', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('PLATFORM_INTEGRATOR_ID', PLATFORM_INTEGRATOR_ID);
    findByDid.mockReset();
    findById.mockReset();
    upsert.mockReset();
    link.mockReset();
    ensurePersonalAccount.mockReset();
    listAccessible.mockReset();
    auditRecord.mockReset();
    auditRecord.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates a first-party user and issues a platform JWT, not a ramp client_token', async () => {
    const { platformAuthService } = await import('../../src/services/platform-auth.service.js');
    const { isPlatformToken } = await import('../../src/lib/jwt.js');

    const userId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const accountId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    findByDid.mockResolvedValue(null);
    upsert.mockResolvedValue({
      id: userId,
      integratorId: PLATFORM_INTEGRATOR_ID,
      integratorUserId: 'did:privy:abc',
      status: EndUserStatus.Active,
    });
    ensurePersonalAccount.mockResolvedValue({ id: accountId });
    listAccessible.mockResolvedValue([
      {
        id: accountId,
        type: AccountType.Personal,
        displayName: 'Personal',
        role: AccountAccessRole.Owner,
        status: AccountStatus.Active,
      },
    ]);

    const session = await platformAuthService.signIn({ privyDid: 'did:privy:abc' });

    expect(upsert).toHaveBeenCalledWith({
      integratorId: PLATFORM_INTEGRATOR_ID,
      integratorUserId: 'did:privy:abc',
    });
    expect(isPlatformToken(session.token)).toBe(true);
    expect(session.integratorId).toBe(PLATFORM_INTEGRATOR_ID);
    expect(session.activeAccountId).toBe(accountId);
  });
});
