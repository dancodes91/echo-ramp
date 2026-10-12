import { createHash } from 'node:crypto';
import { z } from 'zod';

import type {
  CreateOrganizationQuorumInput,
  CreateProviderOrganizationInput,
  OrganizationProvider,
  OrganizationQuorum,
} from '../contracts/organization.provider.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { getPrivyClient, type PrivyClient } from './privy.client.js';

const keyQuorumSchema = z.object({
  id: z.string().min(1),
  authorization_threshold: z.number().int().positive().nullable().optional(),
}).passthrough();

const organizationSchema = z.object({
  id: z.string().min(1),
  display_name: z.string().optional(),
}).passthrough();

function stubId(kind: 'key_quorum' | 'org', idempotencyKey: string): string {
  const digest = createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 24);
  return `stub_${kind}_${digest}`;
}

export class PrivyOrganizationAdapter implements OrganizationProvider {
  readonly provider = 'privy';

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async createKeyQuorum(input: CreateOrganizationQuorumInput): Promise<OrganizationQuorum> {
    if (this.stubMode) {
      return {
        id: stubId('key_quorum', input.idempotencyKey),
        authorizationThreshold: input.authorizationThreshold,
      };
    }

    const userIds = input.members.flatMap((member) =>
      member.privyUserId ? [member.privyUserId] : [],
    );
    const publicKeys = input.members.flatMap((member) =>
      member.publicKey ? [member.publicKey] : [],
    );
    const created = await this.client.request({
      method: 'POST',
      path: '/key_quorums',
      body: {
        display_name: input.displayName,
        user_ids: userIds,
        public_keys: publicKeys,
        authorization_threshold: input.authorizationThreshold,
      },
      idempotencyKey: input.idempotencyKey,
      schema: keyQuorumSchema,
    });
    return {
      id: created.id,
      authorizationThreshold:
        created.authorization_threshold ?? input.authorizationThreshold,
    };
  }

  async createOrganization(input: CreateProviderOrganizationInput): Promise<string> {
    if (this.stubMode) {
      return stubId('org', input.idempotencyKey);
    }

    const created = await this.client.request({
      method: 'POST',
      path: '/organizations',
      body: {
        display_name: input.displayName,
        default_key_quorum_id: input.defaultKeyQuorumId,
      },
      idempotencyKey: input.idempotencyKey,
      schema: organizationSchema,
    });
    return created.id;
  }
}

let instance: PrivyOrganizationAdapter | null = null;

export function getPrivyOrganizationAdapter(): PrivyOrganizationAdapter {
  if (!instance) {
    instance = new PrivyOrganizationAdapter();
  }
  return instance;
}

export function resetPrivyOrganizationAdapter(): void {
  instance = null;
}
