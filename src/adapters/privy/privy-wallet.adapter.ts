/**
 * Privy's EVM wallet boundary.
 *
 * Production creates the wallet with `owner.user_id` set to the authenticated
 * Privy DID. Echo makes the API call so it can atomically set the write-once
 * `external_id`, but the user — not Rheza's app key — controls the wallet.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import type {
  EnsureWalletInput,
  ProviderWallet,
  WalletProvider,
} from '../contracts/wallet.provider.js';
import type { Caip2ChainId, ProviderRef } from '../contracts/common.js';
import { AdapterError } from '../adapter.types.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { primaryChain } from '../../lib/chains.js';
import { PrivyApiError, getPrivyClient, type PrivyClient } from './privy.client.js';
import { VerificationSubjectType } from '../../types/index.js';

const PROVIDER = 'privy' as const;

const entitySchema = z.object({
  id: z.string().min(1),
  type: z.enum(['user', 'organization']),
});

const walletDataSchema = z.object({
  id: z.string().min(1),
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  chain_type: z.literal('ethereum'),
  external_id: z.string().nullable().optional(),
  entity: entitySchema.nullable().optional(),
  created_at: z.number().nonnegative(),
});

type WalletData = z.infer<typeof walletDataSchema>;

const walletResponseSchema = z.unknown().transform((value) => {
  if (
    value !== null &&
    typeof value === 'object' &&
    'data' in value &&
    !('id' in value)
  ) {
    return (value as { data: unknown }).data;
  }
  return value;
}).pipe(walletDataSchema);
const entityResponseSchema = z.unknown();

interface StubWallet {
  wallet: ProviderWallet;
  entity: ProviderRef | null;
}

const stubWallets = new Map<string, StubWallet>();

function stubAddress(externalId: string): string {
  return `0x${createHash('sha256').update(externalId).digest('hex').slice(0, 40)}`;
}

function toProviderWallet(
  data: WalletData,
  chain: Caip2ChainId = primaryChain().caip2,
): ProviderWallet {
  return {
    ref: { provider: PROVIDER, id: data.id },
    address: data.address,
    chain,
    externalId: data.external_id ?? null,
    ownerSubjectId: data.entity?.id ?? null,
    createdAt: new Date(data.created_at),
  };
}

function entityType(subjectType: VerificationSubjectType): 'user' | 'organization' {
  return subjectType === VerificationSubjectType.Business ? 'organization' : 'user';
}

export class PrivyWalletAdapter implements Pick<
  WalletProvider,
  'provider' | 'ensureWallet' | 'getWalletByExternalId' | 'getWallet' | 'attachSubject'
> {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async ensureWallet(input: EnsureWalletInput): Promise<ProviderWallet> {
    const existing = await this.getWalletByExternalId(input.accountId);
    if (existing) {
      return existing;
    }

    if (this.stubMode) {
      const wallet: ProviderWallet = {
        ref: { provider: PROVIDER, id: `stub_${input.accountId}` },
        address: stubAddress(input.accountId),
        chain: input.chain,
        externalId: input.accountId,
        ownerSubjectId: input.entityId,
        createdAt: new Date(),
      };
      stubWallets.set(input.accountId, {
        wallet,
        entity: { provider: PROVIDER, id: input.entityId },
      });
      return wallet;
    }

    try {
      return toProviderWallet(
        await this.client.request({
          method: 'POST',
          path: '/wallets',
          body: {
            chain_type: 'ethereum',
            // User DID as owner keeps control with the authenticated user.
            // App-secret creates do not auto-assign entity, so set it here.
            owner: { user_id: input.ownerSubjectId },
            external_id: input.accountId,
            entity: {
              id: input.entityId,
              type: entityType(input.entityType),
            },
            // Privy documents wallet-create idempotency in the body. The HTTP
            // client also sends the standard header for compatibility.
            idempotency_key: input.idempotencyKey,
          },
          idempotencyKey: input.idempotencyKey,
          schema: walletResponseSchema,
        }),
        input.chain,
      );
    } catch (error) {
      // If a create response was lost or another request won the race, resolve
      // by the write-once external id before deciding the operation failed.
      const created = await this.getWalletByExternalId(input.accountId);
      if (created) {
        return created;
      }
      throw error;
    }
  }

  async getWalletByExternalId(externalId: string): Promise<ProviderWallet | null> {
    if (this.stubMode) {
      return stubWallets.get(externalId)?.wallet ?? null;
    }
    return this.fetchWallet(`ext_wal_${externalId}`);
  }

  async getWallet(ref: ProviderRef): Promise<ProviderWallet | null> {
    if (ref.provider !== PROVIDER) {
      return null;
    }
    if (this.stubMode) {
      for (const entry of stubWallets.values()) {
        if (entry.wallet.ref.id === ref.id) {
          return entry.wallet;
        }
      }
      return null;
    }
    return this.fetchWallet(ref.id);
  }

  async attachSubject(input: {
    readonly walletRef: ProviderRef;
    readonly subject: ProviderRef;
    readonly subjectType: VerificationSubjectType;
    readonly idempotencyKey: string;
  }): Promise<void> {
    if (input.walletRef.provider !== PROVIDER || input.subject.provider !== PROVIDER) {
      throw new AdapterError('Privy cannot attach another provider’s reference', PROVIDER, 'invalid_reference');
    }

    if (this.stubMode) {
      for (const [externalId, entry] of stubWallets) {
        if (entry.wallet.ref.id === input.walletRef.id) {
          const updated: ProviderWallet = {
            ...entry.wallet,
            ownerSubjectId: input.subject.id,
          };
          stubWallets.set(externalId, { wallet: updated, entity: input.subject });
          return;
        }
      }
      throw new AdapterError('Privy wallet not found', PROVIDER, 'wallet_not_found', 404);
    }

    try {
      await this.client.request({
        method: 'POST',
        path: `/wallets/${encodeURIComponent(input.walletRef.id)}/entity`,
        body: {
          id: input.subject.id,
          type: entityType(input.subjectType),
        },
        idempotencyKey: input.idempotencyKey,
        schema: entityResponseSchema,
      });
    } catch (error) {
      // Entity is immutable. A concurrent synchronization may have won the
      // race; accept that only after reading back the exact same subject.
      if (
        error instanceof PrivyApiError &&
        error.detail.code === 'wallet_entity_already_set'
      ) {
        const current = await this.getWallet(input.walletRef);
        if (current?.ownerSubjectId === input.subject.id) {
          return;
        }
      }
      throw error;
    }
  }

  private async fetchWallet(id: string): Promise<ProviderWallet | null> {
    try {
      const data = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodeURIComponent(id)}`,
        schema: walletResponseSchema,
      });
      return toProviderWallet(data);
    } catch (error) {
      if (error instanceof PrivyApiError && error.detail.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

let instance: PrivyWalletAdapter | null = null;

export function getPrivyWalletAdapter(): PrivyWalletAdapter {
  if (!instance) {
    instance = new PrivyWalletAdapter();
  }
  return instance;
}

export function resetPrivyWalletAdapter(): void {
  instance = null;
  stubWallets.clear();
}
