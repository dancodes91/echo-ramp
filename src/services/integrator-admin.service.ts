/**
 * Operator create / rotate / revoke for partner Server API keys.
 *
 * Plaintext is returned once from create and rotate. It is never persisted
 * except as an AES envelope and a SHA-256 key hash. Listing shows prefixes
 * and status only.
 */
import { IntegratorStatus, type IntegratorAccount } from '../types/index.js';
import { ConflictError, NotFoundError } from '../errors/app.error.js';
import { ValidationError } from '../errors/validation.error.js';
import { integratorsRepo } from '../db/repositories/integrators.repo.js';
import { generateIntegratorCredentials } from '../lib/integrator-credentials.js';
import { encryptSecret } from '../lib/secret-box.js';
import { auditService } from './audit.service.js';

export interface IntegratorPublicView {
  id: string;
  name: string;
  status: string;
  api_key_prefix: string;
  created_at: string;
  updated_at: string;
}

export interface IntegratorSecretOnceView extends IntegratorPublicView {
  credentials: {
    api_key: string;
    api_secret: string;
  };
}

function toPublic(integrator: IntegratorAccount): IntegratorPublicView {
  return {
    id: integrator.id,
    name: integrator.name,
    status: integrator.status,
    api_key_prefix: integrator.apiKeyPrefix,
    created_at: integrator.createdAt.toISOString(),
    updated_at: integrator.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === '23505',
  );
}

export class IntegratorAdminService {
  async list(): Promise<{ items: IntegratorPublicView[]; note: string }> {
    const items = await integratorsRepo.listSummaries();
    return {
      items: items.map(toPublic),
      note: 'Create or rotate a key to see the plaintext once. Prefixes and status are listed after that. HMAC is required in sandbox and live.',
    };
  }

  async create(input: {
    name: string;
    actorId: string;
    ipAddress: string | null;
  }): Promise<IntegratorSecretOnceView> {
    const name = input.name.trim();
    if (name.length === 0) {
      throw new ValidationError('Integrator name is required');
    }

    const credentials = generateIntegratorCredentials();
    try {
      const integrator = await integratorsRepo.create({
        name,
        apiKeyHash: credentials.apiKeyHash,
        apiSecretEncrypted: encryptSecret(credentials.apiSecret),
        apiKeyPrefix: credentials.apiKeyPrefix,
        revenueShareBps: 0,
      });

      await auditService.record({
        actorType: 'admin',
        actorId: input.actorId,
        action: 'integrator.created',
        resourceType: 'integrator',
        resourceId: integrator.id,
        changes: { name, api_key_prefix: credentials.apiKeyPrefix },
        ipAddress: input.ipAddress,
      });

      return {
        ...toPublic(integrator),
        credentials: {
          api_key: credentials.apiKey,
          api_secret: credentials.apiSecret,
        },
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('An integrator with this API key already exists');
      }
      throw error;
    }
  }

  async rotate(input: {
    id: string;
    actorId: string;
    ipAddress: string | null;
  }): Promise<IntegratorSecretOnceView> {
    const existing = await integratorsRepo.findById(input.id);
    if (!existing) {
      throw new NotFoundError('Integrator was not found');
    }
    if (existing.status !== IntegratorStatus.Active) {
      throw new ConflictError('Suspended integrators cannot rotate keys');
    }

    const credentials = generateIntegratorCredentials();
    try {
      const updated = await integratorsRepo.replaceCredentials({
        id: existing.id,
        apiKeyHash: credentials.apiKeyHash,
        apiSecretEncrypted: encryptSecret(credentials.apiSecret),
        apiKeyPrefix: credentials.apiKeyPrefix,
      });
      if (!updated) {
        throw new NotFoundError('Integrator was not found');
      }

      await auditService.record({
        actorType: 'admin',
        actorId: input.actorId,
        action: 'integrator.key_rotated',
        resourceType: 'integrator',
        resourceId: updated.id,
        changes: {
          previous_prefix: existing.apiKeyPrefix,
          api_key_prefix: credentials.apiKeyPrefix,
        },
        ipAddress: input.ipAddress,
      });

      return {
        ...toPublic(updated),
        credentials: {
          api_key: credentials.apiKey,
          api_secret: credentials.apiSecret,
        },
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Generated API key collided; retry rotate');
      }
      throw error;
    }
  }

  async revoke(input: {
    id: string;
    actorId: string;
    ipAddress: string | null;
  }): Promise<IntegratorPublicView> {
    const existing = await integratorsRepo.findById(input.id);
    if (!existing) {
      throw new NotFoundError('Integrator was not found');
    }

    const updated =
      existing.status === IntegratorStatus.Suspended
        ? existing
        : await integratorsRepo.updateStatus(existing.id, IntegratorStatus.Suspended);
    if (!updated) {
      throw new NotFoundError('Integrator was not found');
    }

    if (existing.status !== IntegratorStatus.Suspended) {
      await auditService.record({
        actorType: 'admin',
        actorId: input.actorId,
        action: 'integrator.revoked',
        resourceType: 'integrator',
        resourceId: updated.id,
        changes: { previous_status: existing.status, status: updated.status },
        ipAddress: input.ipAddress,
      });
    }

    return toPublic(updated);
  }
}

export const integratorAdminService = new IntegratorAdminService();
