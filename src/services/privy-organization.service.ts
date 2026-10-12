import { AdapterError } from '../adapters/adapter.types.js';
import {
  getPrivyOrganizationAdapter,
} from '../adapters/privy/privy-organization.adapter.js';
import type { OrganizationProvider } from '../adapters/contracts/organization.provider.js';
import { accountAccessRepo } from '../db/repositories/accounts.repo.js';
import {
  privyOrganizationProvisioningRepo,
  type PrivyOrganizationProvisioningRecord,
} from '../db/repositories/privy-organization-provisioning.repo.js';
import { AppError } from '../errors/app.error.js';
import { auditService } from './audit.service.js';

const MINIMUM_QUORUM_MEMBERS = 2;
const AUTHORIZATION_THRESHOLD = 2;

export class OrganizationQuorumSetupError extends AppError {
  constructor(reason: string, details: Record<string, unknown>) {
    super(
      'organization_quorum_setup_required',
      'At least two active business administrators with linked Privy identities are required',
      409,
      undefined,
      { reason, ...details },
    );
    this.name = 'OrganizationQuorumSetupError';
  }
}

function rosterIds(record: PrivyOrganizationProvisioningRecord): string[] {
  const members = record.rosterMetadata.members;
  if (!Array.isArray(members)) return [];
  return members.flatMap((member) => {
    if (
      typeof member === 'object' &&
      member !== null &&
      typeof (member as { privy_user_id?: unknown }).privy_user_id === 'string'
    ) {
      return [(member as { privy_user_id: string }).privy_user_id];
    }
    return [];
  }).sort();
}

export class PrivyOrganizationService {
  constructor(
    private readonly adapter: OrganizationProvider = getPrivyOrganizationAdapter(),
  ) {}

  async ensureOrganization(input: {
    readonly accountId: string;
    readonly displayName: string;
    readonly actorUserId: string;
  }): Promise<string> {
    const current = await privyOrganizationProvisioningRepo.find(input.accountId);
    if (current?.organizationId) {
      return current.organizationId;
    }

    const administrators = await accountAccessRepo.listActivePrivyAdministrators(input.accountId);
    const roster = administrators.map((member) => ({
      internal_user_id: member.userId,
      privy_user_id: member.privyUserId,
      account_role: member.role,
      organization_role: 'administrator',
    }));
    const prepared = await privyOrganizationProvisioningRepo.prepare({
      accountId: input.accountId,
      authorizationThreshold: AUTHORIZATION_THRESHOLD,
      rosterMetadata: {
        source: 'active_account_owner_and_admin_members',
        member_count: roster.length,
        members: roster,
      },
    });

    if (administrators.length < MINIMUM_QUORUM_MEMBERS) {
      await privyOrganizationProvisioningRepo.recordFailure(
        input.accountId,
        'organization_quorum_setup_required',
      );
      throw new OrganizationQuorumSetupError('insufficient_linked_administrators', {
        account_id: input.accountId,
        available_members: administrators.length,
        required_members: MINIMUM_QUORUM_MEMBERS,
      });
    }

    if (prepared.keyQuorumId) {
      const persistedIds = rosterIds(prepared);
      const currentIds = administrators.map((member) => member.privyUserId).sort();
      if (
        persistedIds.length !== currentIds.length ||
        persistedIds.some((id, index) => id !== currentIds[index])
      ) {
        await privyOrganizationProvisioningRepo.recordFailure(
          input.accountId,
          'organization_quorum_roster_changed',
        );
        throw new OrganizationQuorumSetupError('roster_changed_after_quorum_creation', {
          account_id: input.accountId,
        });
      }
    }

    let keyQuorumId = prepared.keyQuorumId;
    try {
      if (!keyQuorumId) {
        const quorum = await this.adapter.createKeyQuorum({
          displayName: `${input.displayName} administrators`,
          members: administrators.map((member) => ({
            privyUserId: member.privyUserId,
          })),
          authorizationThreshold: AUTHORIZATION_THRESHOLD,
          idempotencyKey: `business-quorum-${input.accountId}`,
        });
        if (quorum.authorizationThreshold <= 1) {
          throw new OrganizationQuorumSetupError('unsafe_provider_threshold', {
            account_id: input.accountId,
          });
        }
        keyQuorumId = quorum.id;
        await privyOrganizationProvisioningRepo.recordQuorum(input.accountId, keyQuorumId);
      }

      const organizationId = await this.adapter.createOrganization({
        displayName: input.displayName,
        defaultKeyQuorumId: keyQuorumId,
        idempotencyKey: `business-organization-${input.accountId}`,
      });
      await privyOrganizationProvisioningRepo.recordOrganization(
        input.accountId,
        organizationId,
      );
      await auditService.record({
        actorType: 'user',
        actorId: input.actorUserId,
        action: 'privy.organization_provisioned',
        resourceType: 'account',
        resourceId: input.accountId,
        changes: {
          organization_id: organizationId,
          key_quorum_id: keyQuorumId,
          authorization_threshold: AUTHORIZATION_THRESHOLD,
          member_count: administrators.length,
        },
      });
      return organizationId;
    } catch (error) {
      const errorCode =
        error instanceof AppError
          ? error.code
          : error instanceof AdapterError
            ? error.code ?? 'organization_provisioning_failed'
          : 'organization_provisioning_failed';
      await privyOrganizationProvisioningRepo.recordFailure(input.accountId, errorCode);
      throw error;
    }
  }
}

export const privyOrganizationService = new PrivyOrganizationService();
