import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { TRADE_RAMP_CAPABILITIES } from '../../src/domain/trade-ramp.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('trade ramp boundary', () => {
  it('keeps trade settlement and the ramp record off programmable payments', () => {
    const files = [
      'src/services/trade-settlement.service.ts',
      'src/services/trade-ramp.service.ts',
      'src/services/workspace.service.ts',
      'src/domain/trade-settlement.ts',
      'src/domain/trade-ramp.ts',
    ];
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).not.toContain('/payments/programmable');
      expect(source, file).not.toContain('createEscrow');
    }
    expect(TRADE_RAMP_CAPABILITIES.programmable_escrow).toBe('not_used');
    expect(TRADE_RAMP_CAPABILITIES.withdrawal).toBe('pending_provider_confirmation');
    expect(TRADE_RAMP_CAPABILITIES.embedded_onboarding).toBe('pending_provider_confirmation');
    expect(TRADE_RAMP_CAPABILITIES.nddid_allowlist).toBe('pending_provider_confirmation');
    expect(TRADE_RAMP_CAPABILITIES.escrow).toBe('safe');
  });
});
