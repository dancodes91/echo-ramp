/**
 * The 24 Nov 2026 commodity catalogue, as a schedule the two businesses sign.
 * A gate records evidence. It does not create a Safe payment.
 */
import { createHash } from 'node:crypto';

import { CATALOGUE_GATES } from './trade-catalogue.gates.js';

export { CATALOGUE_GATES };

export const CATALOGUE_VERSION = '2026-11-24' as const;

export const CATALOGUE_MODULES = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N',
] as const;

export type CatalogueModule = (typeof CATALOGUE_MODULES)[number];
export type CatalogueTemplate = 'A' | 'B' | 'C';
export type CatalogueApplicability = 'core' | 'conditional' | 'financed' | 'downstream';
export type CustodyRoute = 'bank_fiat' | 'regulated_stablecoin';

export type CatalogueGate = {
  id: string;
  module: CatalogueModule;
  title: string;
  applicability: CatalogueApplicability;
};

export const MODULE_TITLES: Record<CatalogueModule, string> = {
  A: 'Origination, identity and compliance',
  B: 'Contract, financing and risk',
  C: 'Escrow setup and funding record',
  D: 'Source and pre-shipment',
  E: 'Loading and dispatch',
  F: 'In transit',
  G: 'Arrival',
  H: 'Destination inspection',
  I: 'Payment-release record',
  J: 'Offloading, customs and storage',
  K: 'Inland and warehouse',
  L: 'End-buyer collections',
  M: 'Exceptions and disputes',
  N: 'Custody and platform security',
};

export const TEMPLATE_LABELS: Record<CatalogueTemplate, string> = {
  A: 'Destination inspection. Pay after inspection and one objection window.',
  B: 'Receivables. Pay at the purchase, dispatch, or document trigger.',
  C: 'Warehouse. Pay against a warehouse receipt. Shipping gates stay off.',
};

/** Template C leaves E, F, and G off. A trade can still turn a module on. */
export const TEMPLATE_MODULES: Record<CatalogueTemplate, CatalogueModule[]> = {
  A: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'M', 'N'],
  B: ['A', 'B', 'C', 'D', 'E', 'I', 'L', 'M', 'N'],
  C: ['A', 'B', 'C', 'D', 'I', 'K', 'M', 'N'],
};

export const SHIPPING_MODULES: readonly CatalogueModule[] = ['E', 'F', 'G'];

export const BUSINESS_DAY_NOTE = '1 business day from complete evidence, or 2 for a documented complex case.';

export const RECONCILIATION_CHECKS = [
  { id: 'R01', title: 'Executed document register', evidence: 'Freeze each signed contract, financing agreement, and escrow mandate with its hash.' },
  { id: 'R02', title: 'Clause-by-milestone map', evidence: 'Record the signed clause for each gate, or mark the gate as a platform control only.' },
  { id: 'R03', title: 'Product specification', evidence: 'Confirm grade, test method, tolerance, and price basis in the signed contracts.' },
  { id: 'R04', title: 'Ports and deadlines', evidence: 'Match load and discharge ports and the shipment, arrival, and longstop dates.' },
  { id: 'R05', title: 'Back-to-back mismatch', evidence: 'Compare the two legal legs. Mark this not applicable when the trade has one leg.' },
  { id: 'R06', title: 'Order of precedence', evidence: 'Record which document controls if the contract, escrow mandate, and this schedule differ.' },
  { id: 'R07', title: 'Open operating decisions', evidence: 'Record the answer, the signed clause, or the platform-only rule still open for this trade.' },
] as const;

export type ReconciliationCheckId = (typeof RECONCILIATION_CHECKS)[number]['id'];

const RETIRED_IDS = ['N03', 'N07', 'N08', 'N10', 'N12', 'N19', 'N21', 'N22', 'N23'];

export function assertCatalogueIntact(): void {
  const ids = CATALOGUE_GATES.map((gate) => gate.id);
  if (ids.length !== 189 || new Set(ids).size !== 189) {
    throw new Error('The 24 Nov catalogue must keep 189 active gates.');
  }
  if (ids.some((id) => RETIRED_IDS.includes(id))) {
    throw new Error('A retired catalogue id was loaded as an active gate.');
  }
}

export type ActiveGate = CatalogueGate & {
  position: number;
  leg: 1 | 2;
  dependsOn: string | null;
};

export function activeCatalogueGates(input: {
  modules: readonly CatalogueModule[];
  financed: boolean;
  secondLeg: boolean;
  includeConditional: boolean;
}): ActiveGate[] {
  const selected = new Set(input.modules);
  const chosen = (CATALOGUE_GATES as readonly CatalogueGate[]).filter((gate) => {
    if (!selected.has(gate.module)) return false;
    if (gate.applicability === 'core') return true;
    if (gate.applicability === 'conditional') return input.includeConditional;
    if (gate.applicability === 'financed') return input.financed;
    return input.secondLeg;
  });
  const previousInModule = new Map<CatalogueModule, string>();
  return chosen.map((gate, index) => {
    const active: ActiveGate = {
      ...gate,
      position: index + 1,
      leg: gate.applicability === 'downstream' ? 2 : 1,
      dependsOn: previousInModule.get(gate.module) ?? null,
    };
    previousInModule.set(gate.module, gate.id);
    return active;
  });
}

export type ScheduleLeg = {
  position: 1 | 2;
  goods: string;
  usd_cents: string;
  quantity: string;
  incoterm: string;
  load_port: string;
  discharge_port: string;
};

export type ScheduleHashBody = {
  catalogue_version: typeof CATALOGUE_VERSION;
  template: CatalogueTemplate;
  custody_route: CustodyRoute;
  custody_holder: string;
  financed: boolean;
  include_conditional: boolean;
  modules: CatalogueModule[];
  arbiter_name: string;
  arbiter_email: string;
  legs: ScheduleLeg[];
  gates: { position: number; catalogue_id: string; leg: 1 | 2; module: CatalogueModule }[];
};

export function hashSchedule(body: ScheduleHashBody): string {
  const modules = [...body.modules].sort();
  const legs = [...body.legs].sort((left, right) => left.position - right.position);
  const gates = [...body.gates].sort((left, right) => left.position - right.position);
  const canonical = JSON.stringify({
    arbiter_email: body.arbiter_email.trim().toLowerCase(),
    arbiter_name: body.arbiter_name.trim(),
    catalogue_version: body.catalogue_version,
    custody_holder: body.custody_holder.trim(),
    custody_route: body.custody_route,
    financed: body.financed,
    gates: gates.map((gate) => ({
      catalogue_id: gate.catalogue_id,
      leg: gate.leg,
      module: gate.module,
      position: gate.position,
    })),
    include_conditional: body.include_conditional,
    legs: legs.map((leg) => ({
      discharge_port: leg.discharge_port.trim(),
      goods: leg.goods.trim(),
      incoterm: leg.incoterm.trim(),
      load_port: leg.load_port.trim(),
      position: leg.position,
      quantity: leg.quantity.trim(),
      usd_cents: leg.usd_cents,
    })),
    modules,
    template: body.template,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

assertCatalogueIntact();
