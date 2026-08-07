/**
 * W2W transfer UI gating — keep Palisade prep/send as the default when the SDK
 * is configured. Cookie probes are advisory only (passkey popup recovery often
 * still works). Demo sessions must not force the stub hash-paste path.
 */

export function shouldPreferW2wPalisadeFlow(input: {
  palisadeConfigured: boolean;
  manualFallback: boolean;
}): boolean {
  return input.palisadeConfigured && !input.manualFallback;
}

export function shouldShowW2wHashFallback(input: {
  transferOpen: boolean;
  preferPalisade: boolean;
  manualFallback: boolean;
  instructionsLoaded: boolean;
  instructionsError: boolean;
}): boolean {
  if (!input.transferOpen) {
    return false;
  }
  if (input.manualFallback || !input.preferPalisade) {
    return true;
  }
  // Palisade preferred but instructions failed — allow paste as escape hatch.
  return input.instructionsError && !input.instructionsLoaded;
}

export function initialW2wTxHashPrefill(input: {
  demoSession: boolean;
  palisadeConfigured: boolean;
  randomTxHash: () => string;
}): string {
  // Only stub-demo without Palisade gets a fake DEMO… hash for one-click confirm.
  if (input.demoSession && !input.palisadeConfigured) {
    return input.randomTxHash();
  }
  return '';
}
