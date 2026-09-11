import { AuditLog } from '../../types/index.js';
import { query } from '../client.js';
import { mapAuditLog } from '../mappers.js';

export type InsertAuditRow = Omit<AuditLog, 'id' | 'createdAt'>;

export class AuditRepository {
  async insert(input: InsertAuditRow): Promise<AuditLog> {
    const result = await query(
      `INSERT INTO audit_logs (
         actor_type, actor_id, action, resource_type, resource_id, changes, ip_address
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        input.actorType,
        input.actorId,
        input.action,
        input.resourceType,
        input.resourceId,
        JSON.stringify(input.changes),
        input.ipAddress,
      ],
    );
    return mapAuditLog(result.rows[0]);
  }

  async findByResource(resourceType: string, resourceId: string): Promise<AuditLog[]> {
    const result = await query(
      `SELECT * FROM audit_logs
       WHERE resource_type = $1 AND resource_id = $2
       ORDER BY created_at ASC`,
      [resourceType, resourceId],
    );
    return result.rows.map(mapAuditLog);
  }

  async findByAction(action: string, limit = 50): Promise<AuditLog[]> {
    const result = await query(
      `SELECT * FROM audit_logs WHERE action = $1 ORDER BY created_at DESC LIMIT $2`,
      [action, limit],
    );
    return result.rows.map(mapAuditLog);
  }

  async listRecent(limit = 50): Promise<AuditLog[]> {
    const result = await query(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return result.rows.map(mapAuditLog);
  }

  /** Session-scoped audit trail for Ramp Console /debug (resource + changes payload). */
  async findRecentForSession(sessionId: string, limit = 40): Promise<AuditLog[]> {
    const result = await query(
      `SELECT * FROM audit_logs
       WHERE (resource_type = 'session' AND resource_id = $1)
          OR changes::text LIKE '%' || $1 || '%'
       ORDER BY created_at DESC
       LIMIT $2`,
      [sessionId, limit],
    );
    return result.rows.map(mapAuditLog);
  }
}

export const auditRepo = new AuditRepository();
