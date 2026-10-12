import { describe, expect, it, vi } from 'vitest';

import { PrivyOrganizationAdapter } from '../../src/adapters/privy/privy-organization.adapter.js';
import { PrivyClient } from '../../src/adapters/privy/privy.client.js';

describe('PrivyOrganizationAdapter', () => {
  it('creates a client-owned quorum before its organization', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request')
      .mockResolvedValueOnce({
        id: 'quorum_1',
        authorization_threshold: 2,
      })
      .mockResolvedValueOnce({
        id: 'org_1',
        display_name: 'Acme',
      });
    const adapter = new PrivyOrganizationAdapter(client, false);

    const quorum = await adapter.createKeyQuorum({
      displayName: 'Acme administrators',
      members: [
        { privyUserId: 'did:privy:owner' },
        { privyUserId: 'did:privy:admin' },
      ],
      authorizationThreshold: 2,
      idempotencyKey: 'business-quorum-account-1',
    });
    const organizationId = await adapter.createOrganization({
      displayName: 'Acme',
      defaultKeyQuorumId: quorum.id,
      idempotencyKey: 'business-organization-account-1',
    });

    expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({
      path: '/key_quorums',
      idempotencyKey: 'business-quorum-account-1',
      body: expect.objectContaining({
        user_ids: ['did:privy:owner', 'did:privy:admin'],
        public_keys: [],
        authorization_threshold: 2,
      }),
    }));
    expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({
      path: '/organizations',
      idempotencyKey: 'business-organization-account-1',
      body: {
        display_name: 'Acme',
        default_key_quorum_id: 'quorum_1',
      },
    }));
    expect(organizationId).toBe('org_1');
  });

  it('uses deterministic isolated references in stub mode', async () => {
    const adapter = new PrivyOrganizationAdapter(
      new PrivyClient('unused', 'unused'),
      true,
    );
    const input = {
      displayName: 'Acme administrators',
      members: [{ privyUserId: 'did:privy:one' }, { privyUserId: 'did:privy:two' }],
      authorizationThreshold: 2,
      idempotencyKey: 'business-quorum-account-1',
    } as const;

    const first = await adapter.createKeyQuorum(input);
    const replay = await adapter.createKeyQuorum(input);

    expect(first).toEqual(replay);
    expect(first.id).toMatch(/^stub_key_quorum_/);
    expect(first.authorizationThreshold).toBe(2);
  });
});
