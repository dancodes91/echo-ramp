import { describe, expect, it, vi } from 'vitest';

import {
  initialW2wTxHashPrefill,
  shouldPreferW2wPalisadeFlow,
  shouldShowW2wHashFallback,
} from './w2w-transfer-ui.js';

describe('w2w-transfer-ui gating', () => {
  it('prefers Palisade for configured demos (not hash paste)', () => {
    expect(
      shouldPreferW2wPalisadeFlow({ palisadeConfigured: true, manualFallback: false }),
    ).toBe(true);
  });

  it('does not prefer Palisade when user chose manual fallback', () => {
    expect(
      shouldPreferW2wPalisadeFlow({ palisadeConfigured: true, manualFallback: true }),
    ).toBe(false);
  });

  it('does not prefer Palisade when SDK is unconfigured', () => {
    expect(
      shouldPreferW2wPalisadeFlow({ palisadeConfigured: false, manualFallback: false }),
    ).toBe(false);
  });

  it('shows hash fallback only when Palisade is off or manual, not while loading', () => {
    expect(
      shouldShowW2wHashFallback({
        transferOpen: true,
        preferPalisade: true,
        manualFallback: false,
        instructionsLoaded: false,
        instructionsError: false,
      }),
    ).toBe(false);

    expect(
      shouldShowW2wHashFallback({
        transferOpen: true,
        preferPalisade: true,
        manualFallback: false,
        instructionsLoaded: false,
        instructionsError: true,
      }),
    ).toBe(true);

    expect(
      shouldShowW2wHashFallback({
        transferOpen: true,
        preferPalisade: false,
        manualFallback: false,
        instructionsLoaded: false,
        instructionsError: false,
      }),
    ).toBe(true);
  });

  it('prefills DEMO hash only for stub demos without Palisade', () => {
    const randomTxHash = vi.fn(() => 'DEMOAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    expect(
      initialW2wTxHashPrefill({
        demoSession: true,
        palisadeConfigured: true,
        randomTxHash,
      }),
    ).toBe('');
    expect(randomTxHash).not.toHaveBeenCalled();

    expect(
      initialW2wTxHashPrefill({
        demoSession: true,
        palisadeConfigured: false,
        randomTxHash,
      }),
    ).toBe('DEMOAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  });
});
