import { base, mainnet, sepolia } from 'viem/chains';

import { getPrivyChainId } from './env';

/** Circle USDC on Ethereum mainnet. */
export const USDC_MAINNET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;

/** Circle USDC on Base. */
export const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;

/** Circle USDC on Ethereum Sepolia. */
export const USDC_SEPOLIA = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' as const;

export const USDC_DECIMALS = 6;

export function echoChain() {
  const id = getPrivyChainId();
  if (id === 1) {
    return mainnet;
  }
  if (id === 11155111) {
    return sepolia;
  }
  return base;
}

export function echoUsdcAddress(): `0x${string}` {
  const id = getPrivyChainId();
  if (id === 1) {
    return USDC_MAINNET;
  }
  if (id === 11155111) {
    return USDC_SEPOLIA;
  }
  return USDC_BASE;
}

export function echoCaip2(): string {
  return `EIP155:${getPrivyChainId()}`;
}

export function echoNetworkLabel(): string {
  const id = getPrivyChainId();
  if (id === 1) {
    return 'Ethereum';
  }
  if (id === 11155111) {
    return 'Ethereum Sepolia';
  }
  return 'Base';
}

export function echoExplorerAddressUrl(address: string): string {
  const id = getPrivyChainId();
  const host =
    id === 1 ? 'https://etherscan.io' : id === 11155111 ? 'https://sepolia.etherscan.io' : 'https://basescan.org';
  return `${host}/address/${address}`;
}

export function echoExplorerTxUrl(hash: string): string {
  const id = getPrivyChainId();
  const host =
    id === 1 ? 'https://etherscan.io' : id === 11155111 ? 'https://sepolia.etherscan.io' : 'https://basescan.org';
  return `${host}/tx/${hash}`;
}

export function echoFaucetUrl(): string | null {
  if (getPrivyChainId() === 11155111) {
    return 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia';
  }
  return null;
}

/**
 * Funding credits the same chain as the wallet. Sandbox thin-core is Base;
 * do not mix Base rails with a Sepolia-only wallet.
 */
export function fundingChainId(): number {
  return getPrivyChainId();
}

export const FUNDING_CHAIN_ID = 8453;

export function fundingCaip2(): `eip155:${number}` {
  return `eip155:${fundingChainId()}`;
}

export function fundingWalletChain(): string {
  return `EIP155:${fundingChainId()}`;
}

export function fundingUsdcAddress(): `0x${string}` {
  return echoUsdcAddress();
}

export function fundingNetworkLabel(): string {
  return echoNetworkLabel();
}
