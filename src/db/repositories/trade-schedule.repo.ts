import type pg from 'pg';

import { getPool, query } from '../client.js';
import { BUSINESS_DAY_NOTE } from '../../domain/trade-catalogue.js';

export type CatalogueFlowRecord = {
  template: 'A' | 'B' | 'C' | null;
  custodyRoute: 'bank_fiat' | 'regulated_stablecoin' | null;
  custodyHolder: string;
  financed: boolean;
  includeConditional: boolean;
  modules: string[];
  arbiterName: string;
  arbiterEmail: string;
};

export type LegalLegRecord = {
  id: string;
  position: 1 | 2;
  goods: string;
  usdCents: string;
  quantity: string;
  incoterm: string;
  loadPort: string;
  dischargePort: string;
};

export type ReconciliationCheckRecord = {
  id: string;
  checkId: string;
  status: 'open' | 'passed' | 'not_applicable';
  note: string;
};

export type ScheduleVersionRecord = {
  id: string;
  tradeId: string;
  version: number;
  bodySha256: string;
  importerSignedAt: string | null;
  exporterSignedAt: string | null;
  lockedAt: string | null;
};

export type ScheduleGateRecord = {
  id: string;
  scheduleVersionId: string;
  position: number;
  catalogueId: string;
  leg: 1 | 2;
  module: string;
  title: string;
  optional: boolean;
  dependsOn: string | null;
  businessDayNote: string;
  objectionDays: number;
  usdCents: string;
  result: 'open' | 'pass' | 'fail' | 'adjust';
  resultNote: string;
  objectionNote: string | null;
  objectionOpenedAt: string | null;
  arbiterDirection: 'release' | 'partial' | 'hold' | 'refund' | null;
  arbiterNote: string;
  documentId: string | null;
  evidenceSha256: string | null;
  frozen: boolean;
};

export type GateWrite = {
  position: number;
  catalogueId: string;
  leg: 1 | 2;
  module: string;
  title: string;
  optional: boolean;
  dependsOn: string | null;
  usdCents: string;
  result: ScheduleGateRecord['result'];
  resultNote: string;
  objectionNote: string | null;
  objectionOpenedAt: Date | null;
  arbiterDirection: ScheduleGateRecord['arbiterDirection'];
  arbiterNote: string;
  documentId: string | null;
  evidenceSha256: string | null;
  frozen: boolean;
};

type Sql = (text: string, params?: unknown[]) => Promise<pg.QueryResult>;

function cents(value: unknown): string {
  return String(value ?? '0').split('.')[0] || '0';
}

function iso(value: unknown): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function mapFlow(row: Record<string, unknown>): CatalogueFlowRecord {
  const modules = Array.isArray(row.selected_modules) ? row.selected_modules.map(String) : [];
  return {
    template: (row.flow_template as CatalogueFlowRecord['template']) ?? null,
    custodyRoute: (row.custody_route as CatalogueFlowRecord['custodyRoute']) ?? null,
    custodyHolder: String(row.custody_holder ?? ''),
    financed: Boolean(row.catalogue_financed),
    includeConditional: Boolean(row.include_conditional),
    modules,
    arbiterName: String(row.arbiter_name ?? ''),
    arbiterEmail: String(row.arbiter_email ?? ''),
  };
}

function mapLeg(row: Record<string, unknown>): LegalLegRecord {
  return {
    id: String(row.id),
    position: Number(row.position) === 2 ? 2 : 1,
    goods: String(row.goods),
    usdCents: cents(row.usd_cents),
    quantity: String(row.quantity),
    incoterm: String(row.incoterm),
    loadPort: String(row.load_port),
    dischargePort: String(row.discharge_port),
  };
}

function mapCheck(row: Record<string, unknown>): ReconciliationCheckRecord {
  return {
    id: String(row.id),
    checkId: String(row.check_id),
    status: row.status as ReconciliationCheckRecord['status'],
    note: String(row.note ?? ''),
  };
}

function mapVersion(row: Record<string, unknown>): ScheduleVersionRecord {
  return {
    id: String(row.id),
    tradeId: String(row.trade_id),
    version: Number(row.version),
    bodySha256: String(row.body_sha256),
    importerSignedAt: iso(row.importer_signed_at),
    exporterSignedAt: iso(row.exporter_signed_at),
    lockedAt: iso(row.locked_at),
  };
}

function mapGate(row: Record<string, unknown>): ScheduleGateRecord {
  return {
    id: String(row.id),
    scheduleVersionId: String(row.schedule_version_id),
    position: Number(row.position),
    catalogueId: String(row.catalogue_id),
    leg: Number(row.leg_position) === 2 ? 2 : 1,
    module: String(row.module),
    title: String(row.title),
    optional: Boolean(row.optional),
    dependsOn: row.depends_on ? String(row.depends_on) : null,
    businessDayNote: String(row.business_day_note),
    objectionDays: Number(row.objection_days),
    usdCents: cents(row.usd_cents),
    result: row.result as ScheduleGateRecord['result'],
    resultNote: String(row.result_note ?? ''),
    objectionNote: row.objection_note ? String(row.objection_note) : null,
    objectionOpenedAt: iso(row.objection_opened_at),
    arbiterDirection: (row.arbiter_direction as ScheduleGateRecord['arbiterDirection']) ?? null,
    arbiterNote: String(row.arbiter_note ?? ''),
    documentId: row.document_id ? String(row.document_id) : null,
    evidenceSha256: row.evidence_sha256 ? String(row.evidence_sha256) : null,
    frozen: Boolean(row.frozen),
  };
}

async function inTransaction<T>(run: (sql: Sql) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await run((text, params) => client.query(text, params));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function insertGates(sql: Sql, versionId: string, gates: GateWrite[]): Promise<void> {
  for (const gate of gates) {
    await sql(
      `INSERT INTO trade_schedule_gates (
         schedule_version_id, position, catalogue_id, leg_position, module, title, optional, depends_on,
         business_day_note, objection_days, usd_cents, result, result_note, objection_note, objection_opened_at,
         arbiter_direction, arbiter_note, document_id, evidence_sha256, frozen
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [
        versionId,
        gate.position,
        gate.catalogueId,
        gate.leg,
        gate.module,
        gate.title,
        gate.optional,
        gate.dependsOn,
        BUSINESS_DAY_NOTE,
        1,
        gate.usdCents,
        gate.result,
        gate.resultNote,
        gate.objectionNote,
        gate.objectionOpenedAt,
        gate.arbiterDirection,
        gate.arbiterNote,
        gate.documentId,
        gate.evidenceSha256,
        gate.frozen,
      ],
    );
  }
}

export const tradeScheduleRepo = {
  async readFlow(tradeId: string): Promise<CatalogueFlowRecord | null> {
    const result = await query(
      `SELECT flow_template, custody_route, custody_holder, catalogue_financed, include_conditional,
              selected_modules, arbiter_name, arbiter_email
       FROM trades WHERE id = $1`,
      [tradeId],
    );
    return result.rows[0] ? mapFlow(result.rows[0]) : null;
  },

  async writeFlow(input: {
    tradeId: string;
    template: 'A' | 'B' | 'C';
    custodyRoute: 'bank_fiat' | 'regulated_stablecoin';
    custodyHolder: string;
    financed: boolean;
    includeConditional: boolean;
    modules: string[];
    arbiterName: string;
    arbiterEmail: string;
  }): Promise<void> {
    await query(
      `UPDATE trades
       SET flow_template = $2,
           custody_route = $3,
           custody_holder = $4,
           catalogue_financed = $5,
           include_conditional = $6,
           selected_modules = $7,
           arbiter_name = $8,
           arbiter_email = $9,
           updated_at = NOW()
       WHERE id = $1`,
      [
        input.tradeId,
        input.template,
        input.custodyRoute,
        input.custodyHolder,
        input.financed,
        input.includeConditional,
        input.modules,
        input.arbiterName,
        input.arbiterEmail,
      ],
    );
  },

  async listLegs(tradeId: string): Promise<LegalLegRecord[]> {
    const result = await query(
      'SELECT * FROM trade_legal_legs WHERE trade_id = $1 ORDER BY position ASC',
      [tradeId],
    );
    return result.rows.map((row) => mapLeg(row));
  },

  async replaceLegs(tradeId: string, legs: Omit<LegalLegRecord, 'id'>[]): Promise<void> {
    await inTransaction(async (sql) => {
      await sql('DELETE FROM trade_legal_legs WHERE trade_id = $1', [tradeId]);
      for (const leg of legs) {
        await sql(
          `INSERT INTO trade_legal_legs (trade_id, position, goods, usd_cents, quantity, incoterm, load_port, discharge_port)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [tradeId, leg.position, leg.goods, leg.usdCents, leg.quantity, leg.incoterm, leg.loadPort, leg.dischargePort],
        );
      }
    });
  },

  async listChecks(tradeId: string): Promise<ReconciliationCheckRecord[]> {
    const result = await query(
      'SELECT * FROM trade_reconciliation_checks WHERE trade_id = $1 ORDER BY check_id ASC',
      [tradeId],
    );
    return result.rows.map((row) => mapCheck(row));
  },

  async ensureChecks(tradeId: string, checkIds: readonly string[]): Promise<void> {
    for (const checkId of checkIds) {
      await query(
        `INSERT INTO trade_reconciliation_checks (trade_id, check_id, status)
         VALUES ($1, $2, 'open')
         ON CONFLICT (trade_id, check_id) DO NOTHING`,
        [tradeId, checkId],
      );
    }
  },

  async updateCheck(tradeId: string, checkId: string, status: string, note: string): Promise<ReconciliationCheckRecord | null> {
    const result = await query(
      `UPDATE trade_reconciliation_checks
       SET status = $3, note = $4
       WHERE trade_id = $1 AND check_id = $2
       RETURNING *`,
      [tradeId, checkId, status, note],
    );
    return result.rows[0] ? mapCheck(result.rows[0]) : null;
  },

  async listVersions(tradeId: string): Promise<ScheduleVersionRecord[]> {
    const result = await query(
      'SELECT * FROM trade_schedule_versions WHERE trade_id = $1 ORDER BY version ASC',
      [tradeId],
    );
    return result.rows.map((row) => mapVersion(row));
  },

  async listGates(versionId: string): Promise<ScheduleGateRecord[]> {
    const result = await query(
      'SELECT * FROM trade_schedule_gates WHERE schedule_version_id = $1 ORDER BY position ASC',
      [versionId],
    );
    return result.rows.map((row) => mapGate(row));
  },

  async findGate(tradeId: string, gateId: string): Promise<ScheduleGateRecord | null> {
    const result = await query(
      `SELECT g.*
       FROM trade_schedule_gates g
       JOIN trade_schedule_versions v ON v.id = g.schedule_version_id
       WHERE g.id = $2 AND v.trade_id = $1`,
      [tradeId, gateId],
    );
    return result.rows[0] ? mapGate(result.rows[0]) : null;
  },

  async insertVersion(tradeId: string, version: number, bodySha256: string, gates: GateWrite[]): Promise<ScheduleVersionRecord> {
    return inTransaction(async (sql) => {
      const inserted = await sql(
        `INSERT INTO trade_schedule_versions (trade_id, version, body_sha256)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [tradeId, version, bodySha256],
      );
      const record = mapVersion(inserted.rows[0]);
      await insertGates(sql, record.id, gates);
      return record;
    });
  },

  async replaceDraft(versionId: string, bodySha256: string, gates: GateWrite[]): Promise<void> {
    await inTransaction(async (sql) => {
      await sql(
        `UPDATE trade_schedule_versions
         SET body_sha256 = $2,
             importer_signed_at = NULL,
             importer_signed_by = NULL,
             exporter_signed_at = NULL,
             exporter_signed_by = NULL
         WHERE id = $1 AND locked_at IS NULL`,
        [versionId, bodySha256],
      );
      await sql('DELETE FROM trade_schedule_gates WHERE schedule_version_id = $1', [versionId]);
      await insertGates(sql, versionId, gates);
    });
  },

  async signVersion(input: {
    versionId: string;
    side: 'importer' | 'exporter';
    userId: string;
    signedAt: Date;
  }): Promise<ScheduleVersionRecord | null> {
    const signedColumn = input.side === 'importer' ? 'importer_signed_at' : 'exporter_signed_at';
    const userColumn = input.side === 'importer' ? 'importer_signed_by' : 'exporter_signed_by';
    const result = await query(
      `UPDATE trade_schedule_versions
       SET ${signedColumn} = COALESCE(${signedColumn}, $2),
           ${userColumn} = COALESCE(${userColumn}, $3)
       WHERE id = $1 AND locked_at IS NULL
       RETURNING *`,
      [input.versionId, input.signedAt, input.userId],
    );
    return result.rows[0] ? mapVersion(result.rows[0]) : null;
  },

  async lockVersion(versionId: string, lockedAt: Date): Promise<void> {
    await query(
      `UPDATE trade_schedule_versions SET locked_at = COALESCE(locked_at, $2) WHERE id = $1`,
      [versionId, lockedAt],
    );
  },

  async updateGate(gateId: string, patch: Partial<{
    result: string;
    resultNote: string;
    objectionNote: string;
    objectionOpenedAt: Date;
    arbiterDirection: string;
    arbiterNote: string;
    usdCents: string;
    documentId: string;
    evidenceSha256: string | null;
  }>): Promise<ScheduleGateRecord | null> {
    const result = await query(
      `UPDATE trade_schedule_gates
       SET result = COALESCE($2, result),
           result_note = COALESCE($3, result_note),
           objection_note = COALESCE($4, objection_note),
           objection_opened_at = COALESCE($5, objection_opened_at),
           arbiter_direction = COALESCE($6, arbiter_direction),
           arbiter_note = COALESCE($7, arbiter_note),
           usd_cents = COALESCE($8, usd_cents),
           document_id = COALESCE($9, document_id),
           evidence_sha256 = CASE WHEN $10::boolean THEN $11 ELSE evidence_sha256 END
       WHERE id = $1 AND frozen = FALSE
       RETURNING *`,
      [
        gateId,
        patch.result ?? null,
        patch.resultNote ?? null,
        patch.objectionNote ?? null,
        patch.objectionOpenedAt ?? null,
        patch.arbiterDirection ?? null,
        patch.arbiterNote ?? null,
        patch.usdCents ?? null,
        patch.documentId ?? null,
        Object.prototype.hasOwnProperty.call(patch, 'evidenceSha256'),
        patch.evidenceSha256 ?? null,
      ],
    );
    return result.rows[0] ? mapGate(result.rows[0]) : null;
  },
};
