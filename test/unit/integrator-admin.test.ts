import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConflictError, NotFoundError } from '../../src/errors/app.error.js';
import { IntegratorStatus } from '../../src/types/index.js';

const create = vi.fn();
const findById = vi.fn();
const replaceCredentials = vi.fn();
const updateStatus = vi.fn();
const listSummaries = vi.fn();
const auditRecord = vi.fn();

vi.mock('../../src/db/repositories/integrators.repo.js', () => ({
  integratorsRepo: {
    create: (...args: unknown[]) => create(...args),
    findById: (...args: unknown[]) => findById(...args),
    replaceCredentials: (...args: unknown[]) => replaceCredentials(...args),
    updateStatus: (...args: unknown[]) => updateStatus(...args),
    listSummaries: (...args: unknown[]) => listSummaries(...args),
  },
}));

vi.mock('../../src/services/audit.service.js', () => ({
  auditService: {
    record: (...args: unknown[]) => auditRecord(...args),
  },
}));

const { integratorAdminService } = await import('../../src/services/integrator-admin.service.js');
const { isEncryptedSecret } = await import('../../src/lib/secret-box.js');
const { hashApiKey } = await import('../../src/lib/crypto.js');

const NOW = new Date('2026-09-15T12:00:00.000Z');

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Acme',
    apiKeyHash: 'hash',
    apiKeyPrefix: 'echo_ak_abcd',
    revenueShareBps: 0,
    status: IntegratorStatus.Active,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('integratorAdminService', () => {
  beforeEach(() => {
    create.mockReset();
    findById.mockReset();
    replaceCredentials.mockReset();
    updateStatus.mockReset();
    listSummaries.mockReset();
    auditRecord.mockReset();
    auditRecord.mockResolvedValue(null);
  });

  it('encrypts the secret before persist and returns plaintext once', async () => {
    create.mockImplementation(async (input: { apiSecretEncrypted: string; apiKeyHash: string; apiKeyPrefix: string; name: string }) => {
      expect(isEncryptedSecret(input.apiSecretEncrypted)).toBe(true);
      expect(input.apiKeyHash).toHaveLength(64);
      return row({
        name: input.name,
        apiKeyHash: input.apiKeyHash,
        apiKeyPrefix: input.apiKeyPrefix,
      });
    });

    const created = await integratorAdminService.create({
      name: 'Acme',
      actorId: 'admin-api-key',
      ipAddress: '127.0.0.1',
    });

    expect(created.credentials.api_key.startsWith('echo_ak_')).toBe(true);
    expect(created.credentials.api_secret.startsWith('echo_as_')).toBe(true);
    expect(created.api_key_prefix).toBe(created.credentials.api_key.slice(0, 12));
    expect(hashApiKey(created.credentials.api_key)).toBe(create.mock.calls[0]?.[0]?.apiKeyHash);
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({ action: 'integrator.created' }));
  });

  it('rotates to a new hash so the previous key cannot authenticate', async () => {
    const existing = row({ apiKeyHash: 'old-hash', apiKeyPrefix: 'echo_ak_old0' });
    findById.mockResolvedValue(existing);
    replaceCredentials.mockImplementation(async (input: { apiKeyHash: string; apiKeyPrefix: string }) => {
      expect(input.apiKeyHash).not.toBe('old-hash');
      return row({ apiKeyHash: input.apiKeyHash, apiKeyPrefix: input.apiKeyPrefix });
    });

    const rotated = await integratorAdminService.rotate({
      id: existing.id,
      actorId: 'admin-api-key',
      ipAddress: null,
    });

    expect(rotated.credentials.api_key.startsWith('echo_ak_')).toBe(true);
    expect(hashApiKey(rotated.credentials.api_key)).toBe(replaceCredentials.mock.calls[0]?.[0]?.apiKeyHash);
    expect(replaceCredentials.mock.calls[0]?.[0]?.apiKeyHash).not.toBe('old-hash');
  });

  it('refuses to rotate a suspended integrator', async () => {
    findById.mockResolvedValue(row({ status: IntegratorStatus.Suspended }));
    await expect(
      integratorAdminService.rotate({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        actorId: 'admin-api-key',
        ipAddress: null,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(replaceCredentials).not.toHaveBeenCalled();
  });

  it('revokes by suspending the row', async () => {
    const existing = row();
    findById.mockResolvedValue(existing);
    updateStatus.mockResolvedValue(row({ status: IntegratorStatus.Suspended }));

    const revoked = await integratorAdminService.revoke({
      id: existing.id,
      actorId: 'admin-api-key',
      ipAddress: null,
    });

    expect(revoked.status).toBe(IntegratorStatus.Suspended);
    expect(updateStatus).toHaveBeenCalledWith(existing.id, IntegratorStatus.Suspended);
  });

  it('404s when rotating a missing integrator', async () => {
    findById.mockResolvedValue(null);
    await expect(
      integratorAdminService.rotate({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        actorId: 'admin-api-key',
        ipAddress: null,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
