/**
 * Local brand icons for tokens and networks (under /public/images).
 * Paths are static assets — keep filenames stable when swapping art.
 */

const TOKEN_ICON: Record<string, string> = {
  USDC: '/images/tokens/usdc.svg',
  USDT: '/images/tokens/usdt.svg',
  ETH: '/images/tokens/eth.svg',
  XRP: '/images/tokens/xrp.svg',
  POL: '/images/tokens/pol.svg',
  MATIC: '/images/tokens/pol.svg',
  RLUSD: '/images/tokens/rlusd.png',
};

const CHAIN_ICON: Record<string, string> = {
  'eip155:8453': '/images/chains/base.svg',
  'eip155:84532': '/images/chains/base.svg',
  'eip155:1': '/images/chains/ethereum.svg',
  'eip155:11155111': '/images/chains/ethereum.svg',
  'eip155:137': '/images/chains/polygon.svg',
  'eip155:80002': '/images/chains/polygon.svg',
  XRPL: '/images/chains/xrpl.svg',
  xrpl: '/images/chains/xrpl.svg',
};

const CHAIN_ALIAS: Record<string, string> = {
  base: 'eip155:8453',
  'base-mainnet': 'eip155:8453',
  'base-sepolia': 'eip155:84532',
  ethereum: 'eip155:1',
  mainnet: 'eip155:1',
  sepolia: 'eip155:11155111',
  polygon: 'eip155:137',
  'polygon-amoy': 'eip155:80002',
  amoy: 'eip155:80002',
  '8453': 'eip155:8453',
  '84532': 'eip155:84532',
  '1': 'eip155:1',
  '11155111': 'eip155:11155111',
  '137': 'eip155:137',
  '80002': 'eip155:80002',
};

function normalizeAsset(asset: string | null | undefined): string | null {
  const key = asset?.trim().toUpperCase();
  return key || null;
}

function normalizeChain(chain: string | null | undefined): string | null {
  if (!chain) {
    return null;
  }
  const trimmed = chain.trim();
  if (!trimmed) {
    return null;
  }
  if (CHAIN_ICON[trimmed]) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (CHAIN_ICON[lower]) {
    return lower;
  }
  const aliased = CHAIN_ALIAS[lower];
  return aliased && CHAIN_ICON[aliased] ? aliased : null;
}

/** Public path for a token symbol, or null when unknown. */
export function tokenIconSrc(asset: string | null | undefined): string | null {
  const key = normalizeAsset(asset);
  return key ? TOKEN_ICON[key] ?? null : null;
}

/** Public path for a CAIP-2 / alias chain id, or null when unknown. */
export function chainIconSrc(chain: string | null | undefined): string | null {
  const key = normalizeChain(chain);
  return key ? CHAIN_ICON[key] ?? null : null;
}

/**
 * Base’s mark is a rounded square; most other chain icons are circular.
 * UI chrome (clip / border) should follow the brand shape.
 */
export function chainIconShape(
  chain: string | null | undefined,
): 'circle' | 'squircle' {
  const key = normalizeChain(chain);
  if (key === 'eip155:8453' || key === 'eip155:84532') {
    return 'squircle';
  }
  return 'circle';
}
