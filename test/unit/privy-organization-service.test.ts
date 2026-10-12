import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OrganizationProvider } from '../../src/adapters/contracts/organization.provider.js';
import type { PrivyOrganizationProvisioningRecord } from '../../src/db/repositories/privy-organization-provisioning.repo.js';

const mocks = vi.hoisted(() => ({
  listAdministrators: vi.fn(),
  find: vi.fn(),
  prepare: vi.fn(),
  recordQuorum: vi.fn(),
  recordOrganization: vi.fn(),
  recordFailure: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('../../src/db/repositories/accounts.repo.js', () => ({
  accountAccessRepo: {
    listActivePrivyAdministrators: mocks.listAdministrators,
  },
}));

vi.mock('../../src/db/repositories/privy-organization-provisioning.repo.js', () => ({
  privyOrganizationProvisioningRepo: {
    find: mocks.find,
    prepare: mocks.prepare,
    recordQuorum: mocks.recordQuorum,
    recordOrganization: mocks.recordOrganization,
    recordFailure: mocks.recordFailure,
  },
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: { record: mocks.audit },
}));

vi.mock('../../src/adapters/privy/privy-organization.adapter.js', () => ({
  getPrivyOrganizationAdapter: vi.fn(() => ({
    provider: 'privy',
    createKeyQuorum: vi.fn(),
    createOrganization: vi.fn(),
  })),
}));

import {
  OrganizationQuorumSetupError,
  PrivyOrganizationService,
} from '../../src/services/privy-organization.service.js';

function record(
  overrides: Partial<PrivyOrganizationProvisioningRecord> = {},
): PrivyOrganizationProvisioningRecord {
  return {
    accountId: 'account-1',
    keyQuorumId: null,
    organizationId: null,
    authorizationThreshold: 2,
    rosterMetadata: {
      members: [
        { privy_user_id: 'did:privy:owner' },
        { privy_user_id: 'did:privy:admin' },
      ],
    },
    status: 'pending_quorum',
    lastErrorCode: null,
    ...overrides,
  };
}

describe('PrivyOrganizationService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fails closed when fewer than two linked administrators exist', async () => {
    mocks.find.mockResolvedValue(null);
    mocks.listAdministrators.mockResolvedValue([
      { userId: 'owner', role: 'owner', privyUserId: 'did:privy:owner' },
    ]);
    mocks.prepare.mockResolvedValue(record({
      rosterMetadata: { members: [{ privy_user_id: 'did:privy:owner' }] },
    }));
    const adapter: OrganizationProvider = {
      provider: 'privy',
      createKeyQuorum: vi.fn(),
      createOrganization: vi.fn(),
    };

    await expect(new PrivyOrganizationService(adapter).ensureOrganization({
      accountId: 'account-1',
      displayName: 'Acme',
      actorUserId: 'owner',
    })).rejects.toMatchObject({
      code: 'organization_quorum_setup_required',
      details: {
        reason: 'insufficient_linked_administrators',
        available_members: 1,
        required_members: 2,
      },
    } satisfies Partial<OrganizationQuorumSetupError>);
    expect(adapter.createKeyQuorum).not.toHaveBeenCalled();
  });

  it('resumes organization creation without recreating a persisted quorum', async () => {
    const administrators = [
      { userId: 'owner', role: 'owner', privyUserId: 'did:privy:owner' },
      { userId: 'admin', role: 'admin', privyUserId: 'did:privy:admin' },
    ];
    let persisted = record();
    mocks.listAdministrators.mockResolvedValue(administrators);
    mocks.find.mockImplementation(async () => persisted);
    mocks.prepare.mockImplementation(async () => persisted);
    mocks.recordQuorum.mockImplementation(async (_accountId: string, id: string) => {
      persisted = record({ keyQuorumId: id, status: 'quorum_created' });
    });
    mocks.recordFailure.mockImplementation(async () => {
      persisted = record({ keyQuorumId: 'quorum-1', status: 'failed' });
    });
    const adapter: OrganizationProvider = {
      provider: 'privy',
      createKeyQuorum: vi.fn().mockResolvedValue({
        id: 'quorum-1',
        authorizationThreshold: 2,
      }),
      createOrganization: vi.fn()
        .mockRejectedValueOnce(new Error('temporary failure'))
        .mockResolvedValueOnce('org-1'),
    };
    const service = new PrivyOrganizationService(adapter);
    const input = {
      accountId: 'account-1',
      displayName: 'Acme',
      actorUserId: 'owner',
    };

    await expect(service.ensureOrganization(input)).rejects.toThrow('temporary failure');
    await expect(service.ensureOrganization(input)).resolves.toBe('org-1');

    expect(adapter.createKeyQuorum).toHaveBeenCalledTimes(1);
    expect(adapter.createOrganization).toHaveBeenCalledTimes(2);
    expect(mocks.recordOrganization).toHaveBeenCalledWith('account-1', 'org-1');
  });
});
