const COMING_SOON = new Set(['lydiam', 'bcb', 'ripple_otc']);

export function isPalisadeXrplEnabled(): boolean {
  return import.meta.env.VITE_ENABLE_PALISADE_XRPL === 'true';
}

export function isPalisadeLegacySession(
  session: {
    source_asset: string;
    target_asset: string;
  },
  enabled = isPalisadeXrplEnabled(),
): boolean {
  if (!enabled) {
    return false;
  }
  const assets = [session.source_asset, session.target_asset].map((asset) => asset.toUpperCase());
  return assets.includes('RLUSD');
}

export function isComingSoonRail(provider: string): boolean {
  return COMING_SOON.has(provider);
}

export function sessionDirectionToRail(
  direction: 'on_ramp' | 'off_ramp' | 'wallet_to_wallet' | undefined,
): 'onramp' | 'offramp' {
  return direction === 'off_ramp' ? 'offramp' : 'onramp';
}
