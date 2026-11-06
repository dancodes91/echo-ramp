import { afterEach, describe, expect, it, vi } from 'vitest';

const createNamedAccount = vi.fn();
const findNamedAccount = vi.fn();
const findUser = vi.fn();
const requireActiveAccount = vi.fn();
const requireAccount = vi.fn();
const transitionEligible = vi.fn();
const provisionNamedAccount = vi.fn();

vi.mock('../../src/db/repositories/named-accounts.repo.js', () => ({
  namedAccountsRepo: {
    findByAccountId: (...args: unknown[]) => findNamedAccount(...args),
    create: (...args: unknown[]) => createNamedAccount(...args),
    updateStatus: vi.fn(),
  },
}));

vi.mock('../../src/db/repositories/users.repo.js', () => ({
  usersRepo: {
    findById: (...args: unknown[]) => findUser(...args),
  },
}));

vi.mock('../../src/services/account.service.js', () => ({
  accountService: {
    requireActiveAccount: (...args: unknown[]) => requireActiveAccount(...args),
    requireAccount: (...args: unknown[]) => requireAccount(...args),
    ensurePersonalAccount: vi.fn(),
  },
}));

vi.mock('../../src/services/session-state-machine.service.js', () => ({
  sessionStateMachine: {
    transitionEligibleSessionsForUser: (...args: unknown[]) => transitionEligible(...args),
  },
}));

vi.mock('../../src/adapters/index.js', () => ({
  getFiatRailsAdapter: () => ({
    provisionNamedAccount: (...args: unknown[]) => provisionNamedAccount(...args),
  }),
  getComplianceHandoffAdapter: vi.fn(),
  getSumsubAdapter: vi.fn(),
}));

const input = {
  userId: '11111111-1111-4111-8111-111111111111',
  currency: 'USD',
  correlationId: 'echo-test',
  name: 'Ada Lovelace',
  dateOfBirth: '1970-01-01',
  addressLine1: '1 Road',
  city: 'London',
  postcode: 'EC1A',
  country: 'GB',
  nationality: 'GB',
};

describe('named account provisioning', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    createNamedAccount.mockReset();
    findNamedAccount.mockReset();
    findUser.mockReset();
    requireActiveAccount.mockReset();
    requireAccount.mockReset();
    transitionEligible.mockReset();
    provisionNamedAccount.mockReset();
  });

  it('does not invent an IBAN when no bank is connected', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.resetModules();

    const { BcbAdapter } = await import('../../src/adapters/bcb.adapter.js');
    const { canProvisionNamedAccount } = await import('../../src/lib/adapter-mode.js');
    const adapter = new BcbAdapter();

    expect(canProvisionNamedAccount()).toBe(false);
    await expect(adapter.provisionNamedAccount(input)).rejects.toMatchObject({
      code: 'provider_unavailable',
    });
  });

  it('does not save a named account when no bank is connected', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.resetModules();
    findUser.mockResolvedValue({ id: input.userId, integratorId: 'int-1' });
    requireActiveAccount.mockResolvedValue({ id: 'acc-1', type: 'personal', status: 'active' });
    requireAccount.mockResolvedValue({ id: 'acc-1', type: 'personal', status: 'active' });
    findNamedAccount.mockResolvedValue(null);
    provisionNamedAccount.mockResolvedValue({
      accountIdentifier: 'GB00ECHO11111111',
      currency: 'USD',
      correlationId: 'echo-test',
      status: 'active',
    });

    const { complianceService } = await import('../../src/services/compliance.service.js');
    await complianceService.provisionNamedAccountIfNeeded(
      input.userId,
      {
        firstName: 'Ada',
        lastName: 'Lovelace',
        dateOfBirth: input.dateOfBirth,
        addressLine1: input.addressLine1,
        city: input.city,
        postcode: input.postcode,
        country: input.country,
        nationality: input.nationality,
      } as never,
      'acc-1',
    );

    expect(createNamedAccount).not.toHaveBeenCalled();
    expect(provisionNamedAccount).not.toHaveBeenCalled();
    expect(transitionEligible).not.toHaveBeenCalled();
  });
});
