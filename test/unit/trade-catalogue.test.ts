import { describe, expect, it } from 'vitest';

import {
  activeCatalogueGates,
  CATALOGUE_GATES,
  hashSchedule,
  RECONCILIATION_CHECKS,
  SHIPPING_MODULES,
  TEMPLATE_MODULES,
} from '../../src/domain/trade-catalogue.js';

const retired = ['N03', 'N07', 'N08', 'N10', 'N12', 'N19', 'N21', 'N22', 'N23'];

describe('24 Nov catalogue', () => {
  it('keeps 189 active gates and does not renumber retired N ids back in', () => {
    const ids = CATALOGUE_GATES.map((gate) => gate.id);
    expect(ids).toHaveLength(189);
    expect(new Set(ids).size).toBe(189);
    expect(ids.filter((id) => retired.includes(id))).toEqual([]);
    expect(RECONCILIATION_CHECKS.map((check) => check.id)).toEqual(['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07']);
    expect(ids.some((id) => id.startsWith('R'))).toBe(false);
  });

  it('hides shipping gates on the warehouse template unless that module is selected', () => {
    const gates = activeCatalogueGates({
      modules: TEMPLATE_MODULES.C,
      financed: false,
      secondLeg: false,
      includeConditional: true,
    });
    expect(gates.some((gate) => SHIPPING_MODULES.includes(gate.module))).toBe(false);
    expect(gates.some((gate) => gate.id === 'E01')).toBe(false);
    expect(gates.some((gate) => gate.module === 'K')).toBe(true);
  });

  it('keeps conditional gates off until the trade asks for them', () => {
    const hidden = activeCatalogueGates({
      modules: ['K'],
      financed: false,
      secondLeg: false,
      includeConditional: false,
    });
    const shown = activeCatalogueGates({
      modules: ['K'],
      financed: false,
      secondLeg: false,
      includeConditional: true,
    });
    expect(hidden).toHaveLength(0);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((gate) => gate.module === 'K')).toBe(true);
  });

  it('puts the second legal leg on its own gates and does not fold the two prices together', () => {
    const shared = {
      catalogue_version: '2026-11-24' as const,
      template: 'B' as const,
      custody_route: 'bank_fiat' as const,
      custody_holder: 'Harbour bank',
      financed: true,
      include_conditional: false,
      modules: TEMPLATE_MODULES.B,
      arbiter_name: 'Independent arbiter',
      arbiter_email: 'arbiter@example.com',
      gates: [{ position: 1, catalogue_id: 'A01', leg: 1 as const, module: 'A' as const }],
    };
    const first = hashSchedule({
      ...shared,
      legs: [
        { position: 1, goods: 'Sulphur', usd_cents: '100', quantity: '1 MT', incoterm: 'FOB', load_port: 'Load', discharge_port: 'Discharge' },
        { position: 2, goods: 'Sulphur', usd_cents: '250', quantity: '1 MT', incoterm: 'CFR', load_port: 'Load', discharge_port: 'Buyer port' },
      ],
    });
    const second = hashSchedule({
      ...shared,
      legs: [
        { position: 1, goods: 'Sulphur', usd_cents: '100', quantity: '1 MT', incoterm: 'FOB', load_port: 'Load', discharge_port: 'Discharge' },
        { position: 2, goods: 'Sulphur', usd_cents: '900', quantity: '1 MT', incoterm: 'CFR', load_port: 'Load', discharge_port: 'Buyer port' },
      ],
    });
    expect(first).not.toBe(second);
    const downstream = activeCatalogueGates({
      modules: TEMPLATE_MODULES.B,
      financed: true,
      secondLeg: true,
      includeConditional: false,
    });
    expect(downstream.some((gate) => gate.leg === 2)).toBe(true);
    expect(downstream.filter((gate) => gate.leg === 2).every((gate) => gate.applicability === 'downstream')).toBe(true);
  });
});
