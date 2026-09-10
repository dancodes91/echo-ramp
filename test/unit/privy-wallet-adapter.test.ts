import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PrivyWalletAdapter } from '../../src/adapters/privy/privy-wallet.adapter.js';
import { PrivyApiError, PrivyClient } from '../../src/adapters/privy/privy.client.js';
import { VerificationSubjectType } from '../../src/types/index.js';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
const DID = 'did:privy:user-1';
const ORG_ID = 'org_business_1';

const createdWallet = {
  id: 'wallet-1',
  address: '0x0000000000000000000000000000000000000001',
  chain_type: 'ethereum' as const,
  external_id: ACCOUNT_ID,
  entity: { id: DID, type: 'user' as const },
  created_at: 1_700_000_000_000,
};

function ensureInput(overrides: Partial<{
  ownerSubjectId: string;
  entityId: string;
  entityType: VerificationSubjectType;
}> = {}) {
  return {
    accountId: ACCOUNT_ID,
    ownerSubjectId: overrides.ownerSubjectId ?? DID,
    entityId: overrides.entityId ?? DID,
    entityType: overrides.entityType ?? VerificationSubjectType.Individual,
    chain: 'eip155:8453' as const,
    idempotencyKey: `wallet-${ACCOUNT_ID}`,
  };
}

describe('PrivyWalletAdapter in stub mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
  });

  it('provisions the same deterministic non-production wallet idempotently', async () => {
    const adapter = new PrivyWalletAdapter();
    const input = ensureInput();

    const first = await adapter.ensureWallet(input);
    const second = await adapter.ensureWallet(input);

    expect(second).toEqual(first);
    expect(first.externalId).toBe(ACCOUNT_ID);
    expect(first.ownerSubjectId).toBe(DID);
    expect(first.address).toMatch(/^0x[0-9a-f]{40}$/);
  });
});

describe('PrivyWalletAdapter in live mode', () => {
  beforeEach(() => {
    vi.stubEnv('ADAPTER_MODE', 'live');
    vi.restoreAllMocks();
  });

  it('looks up an existing wallet by ext_wal external id', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue(createdWallet);
    const adapter = new PrivyWalletAdapter(client, false);

    const wallet = await adapter.getWalletByExternalId(ACCOUNT_ID);

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET',
      path: `/wallets/ext_wal_${ACCOUNT_ID}`,
    }));
    expect(wallet?.ref.id).toBe('wallet-1');
    expect(wallet?.ownerSubjectId).toBe(DID);
  });

  it('creates a user-owned wallet with external_id and entity when none exists', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockImplementation(async (options) => {
      if (options.method === 'GET') {
        throw new PrivyApiError({
          status: 404,
          code: 'wallet_not_found',
          message: 'missing',
          retryable: false,
        });
      }
      return createdWallet;
    });
    const adapter = new PrivyWalletAdapter(client, false);

    const wallet = await adapter.ensureWallet(ensureInput());

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/wallets',
      idempotencyKey: `wallet-${ACCOUNT_ID}`,
      body: {
        chain_type: 'ethereum',
        owner: { user_id: DID },
        external_id: ACCOUNT_ID,
        entity: { id: DID, type: 'user' },
        idempotency_key: `wallet-${ACCOUNT_ID}`,
      },
    }));
    expect(request.mock.calls.some((call) => {
      const body = call[0]?.body as Record<string, unknown> | undefined;
      return body != null && ('owner_id' in body || (body.owner as { public_key?: string } | undefined)?.public_key);
    })).toBe(false);
    expect(wallet.ref.id).toBe('wallet-1');
    expect(wallet.externalId).toBe(ACCOUNT_ID);
  });

  it('creates a user-owned business wallet whose entity is the organization', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockImplementation(async (options) => {
      if (options.method === 'GET') {
        throw new PrivyApiError({
          status: 404,
          code: 'wallet_not_found',
          message: 'missing',
          retryable: false,
        });
      }
      return {
        ...createdWallet,
        entity: { id: ORG_ID, type: 'organization' as const },
      };
    });
    const adapter = new PrivyWalletAdapter(client, false);

    await adapter.ensureWallet(ensureInput({
      entityId: ORG_ID,
      entityType: VerificationSubjectType.Business,
    }));

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/wallets',
      body: expect.objectContaining({
        owner: { user_id: DID },
        entity: { id: ORG_ID, type: 'organization' },
      }),
    }));
  });

  it('recovers a raced create by looking up the write-once external id', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    let lookups = 0;
    const request = vi.spyOn(client, 'request').mockImplementation(async (options) => {
      if (options.method === 'POST') {
        throw new PrivyApiError({
          status: 409,
          code: 'duplicate_external_id',
          message: 'already exists',
          retryable: false,
        });
      }
      lookups += 1;
      if (lookups === 1) {
        throw new PrivyApiError({
          status: 404,
          code: 'wallet_not_found',
          message: 'missing',
          retryable: false,
        });
      }
      return createdWallet;
    });
    const adapter = new PrivyWalletAdapter(client, false);

    const wallet = await adapter.ensureWallet(ensureInput());

    expect(wallet.ref.id).toBe('wallet-1');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/wallets',
    }));
  });

  it('assigns the immutable Privy entity with an idempotency key', async () => {
    const client = new PrivyClient('app', 'secret', undefined, 'https://api.privy.io');
    const request = vi.spyOn(client, 'request').mockResolvedValue({});
    const adapter = new PrivyWalletAdapter(client, false);

    await adapter.attachSubject({
      walletRef: { provider: 'privy', id: 'wallet-1' },
      subject: { provider: 'privy', id: DID },
      subjectType: VerificationSubjectType.Individual,
      idempotencyKey: 'wallet-entity-1',
    });

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      method: 'POST',
      path: '/wallets/wallet-1/entity',
      body: { id: DID, type: 'user' },
      idempotencyKey: 'wallet-entity-1',
    }));
  });
});
