import { randomBytes } from 'node:crypto';

import { hashApiKey } from '../lib/crypto.js';
import { encryptSecret } from '../lib/secret-box.js';
import { ConflictError, NotFoundError } from '../errors/app.error.js';
import { IntegratorStatus, type IntegratorAccount } from '../types/index.js';
import { integratorsRepo } from '../db/repositories/integrators.repo.js';
import { auditService } from './audit.service.js';

const API_KEY_PREFIX_LENGTH = 12;
const API_KEY_BYTES = 24;
const API_SECRET_BYTES = 32;

export interface IntegratorAdminActor {
  readonly actorId: string;
  readonly ipAddress?: string | null;
}

export interface IntegratorSummaryView {
  readonly id: string;
  readonly name: string;
  readonly status: IntegratorStatus;
  readonly api_key_prefix: string | null;
  readonly created_at: string;
}

export interface IntegratorCredentialsView extends IntegratorSummaryView {
  readonly credentials: {
    readonly api_key: string;
    readonly api_secret: string;
  };
}

function mintCredentials(): { apiKey: string; apiSecret: string; apiKeyPrefix: string } {
  const apiKey = `echo_ak_${randomBytes(API_KEY_BYTES).toString('base64url')}`;
  const apiSecret = `echo_as_${randomBytes(API_SECRET_BYTES).toString('base64url')}`;
  return {
    apiKey,
    apiSecret,
    apiKeyPrefix: apiKey.slice(0, API_KEY_PREFIX_LENGTH),
  };
}

function toSummary(row: IntegratorAccount): IntegratorSummaryView {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    api_key_prefix: row.apiKeyPrefix,
    created_at: row.createdAt.toISOString(),
  };
}

export class IntegratorAdminService {
  async list(): Promise<{ items: IntegratorSummaryView[] }> {
    const items = await integratorsRepo.listSummaries();
    return { items: items.map(toSummary) };
  }

  async create(input: IntegratorAdminActor & { name: string }): Promise<IntegratorCredentialsView> {
    const name = input.name.trim();
    const minted = mintCredentials();
    const created = await integratorsRepo.create({
      name,
      apiKeyHash: hashApiKey(minted.apiKey),
      apiKeyPrefix: minted.apiKeyPrefix,
      apiSecretEncrypted: encryptSecret(minted.apiSecret),
      revenueShareBps: 0,
    });

    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      action: 'integrator.created',
      resourceType: 'integrator',
      resourceId: created.id,
      ipAddress: input.ipAddress ?? null,
      changes: { name, api_key_prefix: minted.apiKeyPrefix },
    });

    return {
      ...toSummary(created),
      credentials: { api_key: minted.apiKey, api_secret: minted.apiSecret },
    };
  }

  async rotate(input: IntegratorAdminActor & { id: string }): Promise<IntegratorCredentialsView> {
    const existing = await integratorsRepo.findById(input.id);
    if (!existing) {
      throw new NotFoundError('Integrator was not found');
    }
    if (existing.status !== IntegratorStatus.Active) {
      throw new ConflictError('Suspended integrators cannot rotate keys');
    }

    const minted = mintCredentials();
    const updated = await integratorsRepo.replaceCredentials({
      id: existing.id,
      apiKeyHash: hashApiKey(minted.apiKey),
      apiKeyPrefix: minted.apiKeyPrefix,
      apiSecretEncrypted: encryptSecret(minted.apiSecret),
    });

    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      action: 'integrator.key_rotated',
      resourceType: 'integrator',
      resourceId: existing.id,
      ipAddress: input.ipAddress ?? null,
      changes: { api_key_prefix: minted.apiKeyPrefix },
    });

    return {
      ...toSummary(updated),
      credentials: { api_key: minted.apiKey, api_secret: minted.apiSecret },
    };
  }

  async revoke(input: IntegratorAdminActor & { id: string }): Promise<IntegratorSummaryView> {
    const existing = await integratorsRepo.findById(input.id);
    if (!existing) {
      throw new NotFoundError('Integrator was not found');
    }

    const revoked = await integratorsRepo.updateStatus(existing.id, IntegratorStatus.Suspended);
    await auditService.record({
      actorType: 'admin',
      actorId: input.actorId,
      action: 'integrator.revoked',
      resourceType: 'integrator',
      resourceId: existing.id,
      ipAddress: input.ipAddress ?? null,
      changes: { from: existing.status, to: IntegratorStatus.Suspended },
    });

    return toSummary(revoked);
  }
}

export const integratorAdminService = new IntegratorAdminService();
