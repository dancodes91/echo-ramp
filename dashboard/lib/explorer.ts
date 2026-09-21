/**
 * Block explorer URLs for Rheza-supported EVM chains.
 *
 * Canonical chain keys are CAIP-2 ids (same as the API). Aliases exist only
 * so UI code can pass a wallet.chain or rail_orders.chain without guessing.
 */

const TX_HOST: Record<string, string> = {
  'eip155:8453': 'https://basescan.org',
  'eip155:1': 'https://etherscan.io',
  'eip155:137': 'https://polygonscan.com',
  'eip155:84532': 'https://sepolia.basescan.org',
  'eip155:11155111': 'https://sepolia.etherscan.io',
  'eip155:80002': 'https://amoy.polygonscan.com',
};

const CHAIN_LABEL: Record<string, string> = {
  'eip155:8453': 'Base',
  'eip155:1': 'Ethereum',
  'eip155:137': 'Polygon',
  'eip155:84532': 'Base Sepolia',
  'eip155:11155111': 'Ethereum Sepolia',
  'eip155:80002': 'Polygon Amoy',
};

const ALIAS: Record<string, string> = {
  base: 'eip155:8453',
  'base-mainnet': 'eip155:8453',
  ethereum: 'eip155:1',
  mainnet: 'eip155:1',
  polygon: 'eip155:137',
  '8453': 'eip155:8453',
  '1': 'eip155:1',
  '137': 'eip155:137',
};

function caip2(chain: string | null | undefined): string | null {
  if (!chain) {
    return null;
  }
  const trimmed = chain.trim();
  if (!trimmed) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (TX_HOST[trimmed]) {
    return trimmed;
  }
  if (TX_HOST[lower]) {
    return lower;
  }
  const aliased = ALIAS[lower];
  return aliased && TX_HOST[aliased] ? aliased : null;
}

function hostFor(chain: string | null | undefined): string | null {
  const id = caip2(chain);
  return id ? TX_HOST[id] ?? null : null;
}

/** Human-readable network name for CAIP-2 / alias chain ids (e.g. Base). */
export function chainNetworkLabel(chain: string | null | undefined): string {
  const id = caip2(chain);
  if (id && CHAIN_LABEL[id]) {
    return CHAIN_LABEL[id];
  }
  return chain?.trim() || 'Unknown network';
}

/** e.g. "USDC on the Base network" */
export function assetOnNetworkLabel(asset: string, chain: string | null | undefined): string {
  return `${asset} on the ${chainNetworkLabel(chain)} network`;
}

export function explorerTxUrl(
  chain: string | null | undefined,
  txHash: string | null | undefined,
): string | null {
  const host = hostFor(chain);
  const hash = txHash?.trim();
  if (!host || !hash) {
    return null;
  }
  return `${host}/tx/${hash}`;
}

export function explorerAddressUrl(
  chain: string | null | undefined,
  address: string | null | undefined,
): string | null {
  const host = hostFor(chain);
  const value = address?.trim();
  if (!host || !value) {
    return null;
  }
  return `${host}/address/${value}`;
}
