import { auditRepo } from '../db/repositories/audit.repo.js';
import { logger } from '../lib/logger.js';
import { AuditActorType, AuditLog } from '../types/index.js';

const log = logger.child({ name: 'audit' });

const REDACT_KEY_PATTERN =
  /(secret|token|password|authorization|cookie|raw_snapshot|access_token|refresh_token|id_token|public_token|api_key|api_secret|provider_token|private_key|seed|webhook_secret|webhookSecret|kyc|document|aadhaar|pan|totp)/i;

export interface RecordAuditInput {
  actorType: AuditActorType;
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  changes?: Record<string, unknown>;
  ipAddress?: string | null;
}

/** Strip secrets / heavy PII blobs from audit change payloads. */
export function redactAuditChanges(
  changes: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!changes) {
    return {};
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (REDACT_KEY_PATTERN.test(key)) {
      out[key] = '[redacted]';
      continue;
    }
    if (key === 'address' && typeof value === 'string' && value.length > 8) {
      out[key] = `…${value.slice(-4)}`;
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      out[key] = redactAuditChanges(value as Record<string, unknown>);
      continue;
    }
    out[key] = value;
  }
  return out;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * audit_logs.actor_id is a UUID column. Non-UUID actors (the shared admin API key)
 * would fail the insert, so they are kept as a label in `changes` instead.
 */
function splitActor(
  actorId: string | null | undefined,
  changes: Record<string, unknown>,
): { actorId: string | null; changes: Record<string, unknown> } {
  if (!actorId || UUID_PATTERN.test(actorId)) {
    return { actorId: actorId ?? null, changes };
  }
  return { actorId: null, changes: { ...changes, actor_label: actorId } };
}

export class AuditService {
  /**
   * Persist an audit row. Never throws — audit failure must not break money / session paths.
   */
  async record(input: RecordAuditInput): Promise<AuditLog | null> {
    const actor = splitActor(input.actorId, redactAuditChanges(input.changes));
    try {
      return await auditRepo.insert({
        actorType: input.actorType,
        actorId: actor.actorId,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        changes: actor.changes,
        ipAddress: input.ipAddress ?? null,
      });
    } catch (err) {
      log.warn({ err, action: input.action, resourceType: input.resourceType }, 'audit_write_failed');
      return null;
    }
  }
}

export const auditService = new AuditService();
