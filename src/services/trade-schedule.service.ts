/**
 * Signed catalogue schedule for a server trade.
 * Recording a gate, an objection, or an arbiter direction does not call Safe.
 */
import { AppError } from '../errors/app.error.js';
import { workspacesRepo } from '../db/repositories/workspaces.repo.js';
import {
  tradeScheduleRepo,
  type GateWrite,
  type ScheduleGateRecord,
} from '../db/repositories/trade-schedule.repo.js';
import {
  activeCatalogueGates,
  CATALOGUE_MODULES,
  CATALOGUE_VERSION,
  hashSchedule,
  MODULE_TITLES,
  RECONCILIATION_CHECKS,
  TEMPLATE_LABELS,
  TEMPLATE_MODULES,
  type CatalogueModule,
  type CatalogueTemplate,
  type CustodyRoute,
  type ScheduleHashBody,
  type ScheduleLeg,
} from '../domain/trade-catalogue.js';
import { businessStandingService } from './business-standing.service.js';
import { workspaceService } from './workspace.service.js';

const RECORD_NOTICE = 'This record is not a transfer.';

export type TradeCatalogueView = {
  version: typeof CATALOGUE_VERSION;
  record_notice: string;
  templates: { id: CatalogueTemplate; label: string; modules: CatalogueModule[] }[];
  modules: { id: CatalogueModule; title: string }[];
  template: CatalogueTemplate | null;
  custody_route: CustodyRoute | null;
  custody_holder: string;
  financed: boolean;
  include_conditional: boolean;
  selected_modules: string[];
  arbiter_name: string;
  arbiter_email: string;
  legs: ScheduleLeg[];
  checks: { id: string; check_id: string; title: string; evidence: string; status: string; note: string }[];
  schedule: null | {
    id: string;
    version: number;
    body_sha256: string;
    importer_signed_at: string | null;
    exporter_signed_at: string | null;
    locked_at: string | null;
    gates: {
      id: string;
      position: number;
      catalogue_id: string;
      module: string;
      title: string;
      leg: 1 | 2;
      optional: boolean;
      depends_on: string | null;
      result: string;
      result_note: string;
      objection_note: string | null;
      arbiter_direction: string | null;
      arbiter_note: string;
      usd_cents: string;
      document_id: string | null;
      evidence_sha256: string | null;
      frozen: boolean;
      record_notice: string;
    }[];
  };
};

type ShapeInput = {
  template: CatalogueTemplate;
  custodyRoute: CustodyRoute;
  custodyHolder: string;
  financed: boolean;
  includeConditional: boolean;
  modules: CatalogueModule[];
  arbiterName: string;
  arbiterEmail: string;
  legs: ScheduleLeg[];
};

function catalogueMeta(): Pick<TradeCatalogueView, 'templates' | 'modules'> {
  return {
    templates: (['A', 'B', 'C'] as const).map((id) => ({
      id,
      label: TEMPLATE_LABELS[id],
      modules: TEMPLATE_MODULES[id],
    })),
    modules: CATALOGUE_MODULES.map((id) => ({ id, title: MODULE_TITLES[id] })),
  };
}

function gateWriteFromActive(gate: ReturnType<typeof activeCatalogueGates>[number], prior: ScheduleGateRecord | undefined): GateWrite {
  const completed = Boolean(
    prior && (prior.result !== 'open' || prior.objectionNote || prior.arbiterDirection),
  );
  if (!prior || !completed) {
    return {
      position: gate.position,
      catalogueId: gate.id,
      leg: gate.leg,
      module: gate.module,
      title: gate.title,
      optional: gate.applicability !== 'core',
      dependsOn: gate.dependsOn,
      usdCents: '0',
      result: 'open',
      resultNote: '',
      objectionNote: null,
      objectionOpenedAt: null,
      arbiterDirection: null,
      arbiterNote: '',
      documentId: null,
      evidenceSha256: null,
      frozen: false,
    };
  }
  return {
    position: gate.position,
    catalogueId: gate.id,
    leg: gate.leg,
    module: gate.module,
    title: gate.title,
    optional: gate.applicability !== 'core',
    dependsOn: gate.dependsOn,
    usdCents: prior.usdCents,
    result: prior.result,
    resultNote: prior.resultNote,
    objectionNote: prior.objectionNote,
    objectionOpenedAt: prior.objectionOpenedAt ? new Date(prior.objectionOpenedAt) : null,
    arbiterDirection: prior.arbiterDirection,
    arbiterNote: prior.arbiterNote,
    documentId: prior.documentId,
    evidenceSha256: prior.evidenceSha256,
    frozen: true,
  };
}

function presentGate(gate: ScheduleGateRecord) {
  return {
    id: gate.id,
    position: gate.position,
    catalogue_id: gate.catalogueId,
    module: gate.module,
    title: gate.title,
    leg: gate.leg,
    optional: gate.optional,
    depends_on: gate.dependsOn,
    result: gate.result,
    result_note: gate.resultNote,
    objection_note: gate.objectionNote,
    arbiter_direction: gate.arbiterDirection,
    arbiter_note: gate.arbiterNote,
    usd_cents: gate.usdCents,
    document_id: gate.documentId,
    evidence_sha256: gate.evidenceSha256,
    frozen: gate.frozen,
    record_notice: RECORD_NOTICE,
  };
}

export const tradeScheduleService = {
  async view(tradeId: string): Promise<TradeCatalogueView> {
    const flow = await tradeScheduleRepo.readFlow(tradeId);
    const [legs, checks, versions] = await Promise.all([
      tradeScheduleRepo.listLegs(tradeId),
      tradeScheduleRepo.listChecks(tradeId),
      tradeScheduleRepo.listVersions(tradeId),
    ]);
    const latest = versions[versions.length - 1] ?? null;
    const gates = latest ? await tradeScheduleRepo.listGates(latest.id) : [];
    const checkCopy = new Map(RECONCILIATION_CHECKS.map((item) => [item.id, item]));
    return {
      version: CATALOGUE_VERSION,
      record_notice: RECORD_NOTICE,
      ...catalogueMeta(),
      template: flow?.template ?? null,
      custody_route: flow?.custodyRoute ?? null,
      custody_holder: flow?.custodyHolder ?? '',
      financed: flow?.financed ?? false,
      include_conditional: flow?.includeConditional ?? false,
      selected_modules: flow?.modules ?? [],
      arbiter_name: flow?.arbiterName ?? '',
      arbiter_email: flow?.arbiterEmail ?? '',
      legs: legs.map((leg) => ({
        position: leg.position,
        goods: leg.goods,
        usd_cents: leg.usdCents,
        quantity: leg.quantity,
        incoterm: leg.incoterm,
        load_port: leg.loadPort,
        discharge_port: leg.dischargePort,
      })),
      checks: checks.map((check) => {
        const copy = checkCopy.get(check.checkId as (typeof RECONCILIATION_CHECKS)[number]['id']);
        return {
          id: check.id,
          check_id: check.checkId,
          title: copy?.title ?? check.checkId,
          evidence: copy?.evidence ?? '',
          status: check.status,
          note: check.note,
        };
      }),
      schedule: latest
        ? {
            id: latest.id,
            version: latest.version,
            body_sha256: latest.bodySha256,
            importer_signed_at: latest.importerSignedAt,
            exporter_signed_at: latest.exporterSignedAt,
            locked_at: latest.lockedAt,
            gates: gates.map(presentGate),
          }
        : null,
    };
  },

  async saveShape(userId: string, tradeId: string, input: ShapeInput): Promise<TradeCatalogueView> {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    await workspaceService.signingSide(userId, trade);
    const modules = [...new Set(input.modules)];
    if (modules.length !== input.modules.length) {
      throw new AppError('catalogue_modules', 'Select each module once.', 400);
    }
    const positions = input.legs.map((leg) => leg.position);
    if (!positions.includes(1) || new Set(positions).size !== positions.length) {
      throw new AppError('catalogue_legs', 'A trade needs legal leg 1, and leg 2 only once.', 400);
    }
    const secondLeg = positions.includes(2);
    const active = activeCatalogueGates({
      modules,
      financed: input.financed,
      secondLeg,
      includeConditional: input.includeConditional,
    });
    if (active.length === 0) {
      throw new AppError('catalogue_empty', 'This template and these modules have no active gates.', 400);
    }
    const body: ScheduleHashBody = {
      catalogue_version: CATALOGUE_VERSION,
      template: input.template,
      custody_route: input.custodyRoute,
      custody_holder: input.custodyHolder.trim(),
      financed: input.financed,
      include_conditional: input.includeConditional,
      modules,
      arbiter_name: input.arbiterName.trim(),
      arbiter_email: input.arbiterEmail.trim().toLowerCase(),
      legs: input.legs,
      gates: active.map((gate) => ({
        position: gate.position,
        catalogue_id: gate.id,
        leg: gate.leg,
        module: gate.module,
      })),
    };
    const digest = hashSchedule(body);
    await tradeScheduleRepo.writeFlow({
      tradeId: trade.id,
      template: input.template,
      custodyRoute: input.custodyRoute,
      custodyHolder: body.custody_holder,
      financed: input.financed,
      includeConditional: input.includeConditional,
      modules,
      arbiterName: body.arbiter_name,
      arbiterEmail: body.arbiter_email,
    });
    await tradeScheduleRepo.replaceLegs(trade.id, input.legs.map((leg) => ({
      position: leg.position,
      goods: leg.goods.trim(),
      usdCents: leg.usd_cents,
      quantity: leg.quantity.trim(),
      incoterm: leg.incoterm.trim(),
      loadPort: leg.load_port.trim(),
      dischargePort: leg.discharge_port.trim(),
    })));
    await tradeScheduleRepo.ensureChecks(trade.id, RECONCILIATION_CHECKS.map((check) => check.id));

    const versions = await tradeScheduleRepo.listVersions(trade.id);
    const latest = versions[versions.length - 1] ?? null;
    if (latest && latest.bodySha256 === digest) {
      return this.view(trade.id);
    }
    const priorGates = latest?.lockedAt ? await tradeScheduleRepo.listGates(latest.id) : [];
    const priorByKey = new Map(priorGates.map((gate) => [`${gate.catalogueId}:${gate.leg}`, gate]));
    const writes = active.map((gate) => gateWriteFromActive(gate, priorByKey.get(`${gate.id}:${gate.leg}`)));
    if (!latest || latest.lockedAt || latest.importerSignedAt || latest.exporterSignedAt) {
      const created = await tradeScheduleRepo.insertVersion(trade.id, (latest?.version ?? 0) + 1, digest, writes);
      await workspacesRepo.insertActivity(
        trade.id,
        `Prepared catalogue schedule version ${created.version}. Both businesses sign this version. A signature here does not sign a Safe transaction.`,
      );
    } else {
      await tradeScheduleRepo.replaceDraft(latest.id, digest, writes);
      await workspacesRepo.insertActivity(
        trade.id,
        `Updated catalogue schedule version ${latest.version} before either business signed it. This does not sign a Safe transaction.`,
      );
    }
    return this.view(trade.id);
  },

  async setCheck(userId: string, tradeId: string, input: { checkId: string; status: 'open' | 'passed' | 'not_applicable'; note: string }): Promise<TradeCatalogueView> {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    await workspaceService.signingSide(userId, trade);
    const versions = await tradeScheduleRepo.listVersions(trade.id);
    const latest = versions[versions.length - 1] ?? null;
    if (!latest) {
      throw new AppError('schedule_required', 'Choose the template and modules before the document checks.', 409);
    }
    if (latest.lockedAt) {
      throw new AppError('schedule_locked', 'This schedule version is locked. A change starts the next version.', 409);
    }
    const updated = await tradeScheduleRepo.updateCheck(trade.id, input.checkId, input.status, input.note);
    if (!updated) throw new AppError('check_not_found', 'That check is not on this trade', 404);
    await workspacesRepo.insertActivity(trade.id, `Document check ${input.checkId} is ${input.status.replace('_', ' ')}.`);
    return this.view(trade.id);
  },

  async sign(userId: string, tradeId: string): Promise<TradeCatalogueView> {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    const side = await workspaceService.signingSide(userId, trade);
    const signingAccountId = side === 'importer' ? trade.importerAccountId : trade.exporterAccountId;
    await businessStandingService.requireKybVerified(signingAccountId);
    const versions = await tradeScheduleRepo.listVersions(trade.id);
    const latest = versions[versions.length - 1] ?? null;
    if (!latest) throw new AppError('schedule_required', 'There is no catalogue schedule to sign.', 409);
    if (latest.lockedAt) throw new AppError('schedule_locked', 'This schedule version is already locked.', 409);
    if (side === 'importer' && latest.importerSignedAt) {
      throw new AppError('already_signed', 'You already signed this schedule version.', 400);
    }
    if (side === 'exporter' && latest.exporterSignedAt) {
      throw new AppError('already_signed', 'You already signed this schedule version.', 400);
    }
    const checks = await tradeScheduleRepo.listChecks(trade.id);
    if (checks.length !== RECONCILIATION_CHECKS.length || checks.some((check) => check.status === 'open')) {
      throw new AppError('checks_open', 'Pass each document check, or mark it not applicable, before both businesses sign.', 409);
    }
    const signed = await tradeScheduleRepo.signVersion({
      versionId: latest.id,
      side,
      userId,
      signedAt: new Date(),
    });
    if (!signed) throw new AppError('schedule_not_found', 'That schedule version is not on this trade', 404);
    if (signed.importerSignedAt && signed.exporterSignedAt) {
      await tradeScheduleRepo.lockVersion(latest.id, new Date());
    }
    await workspacesRepo.insertActivity(
      trade.id,
      `The ${side} signed catalogue schedule version ${latest.version}. This signature does not sign a Safe transaction.`,
    );
    return this.view(trade.id);
  },

  async recordResult(userId: string, tradeId: string, gateId: string, input: { result: 'pass' | 'fail' | 'adjust'; note: string }): Promise<TradeCatalogueView> {
    const gate = await this.requireOpenGate(userId, tradeId, gateId);
    if (gate.result !== 'open') {
      throw new AppError('gate_recorded', 'This gate already has a result. A later schedule version keeps it.', 409);
    }
    const updated = await tradeScheduleRepo.updateGate(gate.id, { result: input.result, resultNote: input.note });
    if (!updated) throw new AppError('gate_frozen', 'This gate is already closed on a signed schedule.', 409);
    await workspacesRepo.insertActivity(
      tradeId,
      `Recorded ${gate.catalogueId} as ${input.result}. ${RECORD_NOTICE}`,
    );
    return this.view(tradeId);
  },

  async openObjection(userId: string, tradeId: string, gateId: string, note: string): Promise<TradeCatalogueView> {
    const gate = await this.requireOpenGate(userId, tradeId, gateId);
    if (gate.objectionNote) {
      throw new AppError('objection_open', 'This gate already has its one objection.', 409);
    }
    const updated = await tradeScheduleRepo.updateGate(gate.id, {
      objectionNote: note,
      objectionOpenedAt: new Date(),
    });
    if (!updated) throw new AppError('gate_frozen', 'This gate is already closed on a signed schedule.', 409);
    await workspacesRepo.insertActivity(
      tradeId,
      `Opened the one objection on ${gate.catalogueId}. ${RECORD_NOTICE} This does not create a Safe proposal.`,
    );
    return this.view(tradeId);
  },

  async recordDirection(
    userId: string,
    tradeId: string,
    gateId: string,
    input: { direction: 'release' | 'partial' | 'hold' | 'refund'; note: string; usdCents: string },
  ): Promise<TradeCatalogueView> {
    const gate = await this.requireOpenGate(userId, tradeId, gateId);
    if (gate.arbiterDirection) {
      throw new AppError('direction_recorded', 'This gate already has an arbiter direction.', 409);
    }
    const updated = await tradeScheduleRepo.updateGate(gate.id, {
      arbiterDirection: input.direction,
      arbiterNote: input.note,
      usdCents: input.usdCents,
    });
    if (!updated) throw new AppError('gate_frozen', 'This gate is already closed on a signed schedule.', 409);
    await workspacesRepo.insertActivity(
      tradeId,
      `Recorded an arbiter direction of ${input.direction} on ${gate.catalogueId} for ${input.usdCents} cents. ${RECORD_NOTICE}`,
    );
    return this.view(tradeId);
  },

  async attachEvidence(userId: string, tradeId: string, gateId: string, documentId: string): Promise<TradeCatalogueView> {
    const gate = await this.requireOpenGate(userId, tradeId, gateId);
    const document = await workspacesRepo.findDocument(tradeId, documentId);
    if (!document) throw new AppError('document_not_found', 'That document is not on this trade', 404);
    const updated = await tradeScheduleRepo.updateGate(gate.id, {
      documentId: document.id,
      evidenceSha256: document.sha256,
    });
    if (!updated) throw new AppError('gate_frozen', 'This gate is already closed on a signed schedule.', 409);
    const hashNote = document.sha256 ? 'The file hash is stored on the gate.' : 'The file hash is absent because the bytes were not stored.';
    await workspacesRepo.insertActivity(tradeId, `Attached ${document.name} to ${gate.catalogueId}. ${hashNote} ${RECORD_NOTICE}`);
    return this.view(tradeId);
  },

  async requireOpenGate(userId: string, tradeId: string, gateId: string): Promise<ScheduleGateRecord> {
    const trade = await workspacesRepo.findTrade(tradeId);
    if (!trade) throw new AppError('trade_not_found', 'Trade not found', 404);
    await workspaceService.signingSide(userId, trade);
    const versions = await tradeScheduleRepo.listVersions(trade.id);
    const latest = versions[versions.length - 1] ?? null;
    if (!latest?.lockedAt) {
      throw new AppError('schedule_unlocked', 'Both businesses sign the schedule before a gate can record evidence.', 409);
    }
    const gate = await tradeScheduleRepo.findGate(trade.id, gateId);
    if (!gate || gate.scheduleVersionId !== latest.id) {
      throw new AppError('gate_not_current', 'Record evidence on a gate in the current schedule version.', 404);
    }
    if (gate.frozen) {
      throw new AppError('gate_frozen', 'This gate was already completed. A new schedule version does not reopen it.', 409);
    }
    return gate;
  },
};
