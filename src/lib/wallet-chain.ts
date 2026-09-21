export const WALLET_CHAIN_XRPL = 'XRPL';
export const WALLET_CHAIN_ETHEREUM = 'EIP155:1';
export const WALLET_CHAIN_SEPOLIA = 'EIP155:11155111';
export const WALLET_CHAIN_BASE = 'EIP155:8453';
export const WALLET_CHAIN_BASE_SEPOLIA = 'EIP155:84532';

const CHAIN_ALIASES: Record<string, string> = {
  XRPL: WALLET_CHAIN_XRPL,
  ETH: WALLET_CHAIN_ETHEREUM,
  ETHEREUM: WALLET_CHAIN_ETHEREUM,
  MAINNET: WALLET_CHAIN_ETHEREUM,
  SEPOLIA: WALLET_CHAIN_SEPOLIA,
  BASE: WALLET_CHAIN_BASE,
  'BASE-MAINNET': WALLET_CHAIN_BASE,
  'BASE-SEPOLIA': WALLET_CHAIN_BASE_SEPOLIA,
  BASESEPOLIA: WALLET_CHAIN_BASE_SEPOLIA,
  [WALLET_CHAIN_ETHEREUM]: WALLET_CHAIN_ETHEREUM,
  [WALLET_CHAIN_SEPOLIA]: WALLET_CHAIN_SEPOLIA,
  [WALLET_CHAIN_BASE]: WALLET_CHAIN_BASE,
  [WALLET_CHAIN_BASE_SEPOLIA]: WALLET_CHAIN_BASE_SEPOLIA,
};

export function normalizeWalletChain(chain: string): string {
  const trimmed = chain.trim();
  const upper = trimmed.toUpperCase();
  if (CHAIN_ALIASES[upper]) {
    return CHAIN_ALIASES[upper];
  }
  const eip = trimmed.match(/^eip155:(\d+)$/i);
  if (eip) {
    return `EIP155:${eip[1]}`;
  }
  return upper;
}

export function isSupportedWalletChain(chain: string): boolean {
  return (
    chain === WALLET_CHAIN_XRPL ||
    chain === WALLET_CHAIN_ETHEREUM ||
    chain === WALLET_CHAIN_SEPOLIA ||
    chain === WALLET_CHAIN_BASE ||
    chain === WALLET_CHAIN_BASE_SEPOLIA
  );
}

export function isEvmWalletChain(chain: string): boolean {
  return /^eip155:\d+$/i.test(chain);
}

export function defaultAssetForChain(chain: string): string {
  return isEvmWalletChain(chain) ? 'USDC' : 'RLUSD';
}
