import { base, baseSepolia, mainnet, polygon, sepolia, type Chain } from 'viem/chains';

import { getPrivyChainId } from './env';

/** Circle USDC on Ethereum mainnet. */
export const USDC_MAINNET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;

/** Circle USDC on Ethereum Sepolia. */
export const USDC_SEPOLIA = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' as const;

/** Circle USDC on Base. */
export const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;

export const USDC_DECIMALS = 6;

const CHAINS: Record<number, Chain> = {
  1: mainnet,
  8453: base,
  137: polygon,
  11155111: sepolia,
  84532: baseSepolia,
};

export function echoChain(): Chain {
  return CHAINS[getPrivyChainId()] ?? base;
}

export function echoUsdcAddress(): `0x${string}` {
  const id = getPrivyChainId();
  if (id === 1 || id === 11155111) {
    return id === 1 ? USDC_MAINNET : USDC_SEPOLIA;
  }
  return USDC_BASE;
}

export function echoCaip2(): string {
  return `eip155:${getPrivyChainId()}`;
}

export function echoNetworkLabel(): string {
  return echoChain().name;
}

export function echoExplorerAddressUrl(address: string): string {
  const explorers = echoChain().blockExplorers?.default.url ?? 'https://basescan.org';
  return `${explorers}/address/${address}`;
}

export function echoExplorerTxUrl(hash: string): string {
  const explorers = echoChain().blockExplorers?.default.url ?? 'https://basescan.org';
  return `${explorers}/tx/${hash}`;
}

export function echoFaucetUrl(): string | null {
  const id = getPrivyChainId();
  if (id === 11155111) {
    return 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia';
  }
  if (id === 84532) {
    return 'https://www.alchemy.com/faucets/base-sepolia';
  }
  return null;
}

/**
 * Stripe card onramp does not support testnets. Sandbox still uses a mainnet
 * CAIP-2 (default Base). Keep this aligned with PRIMARY_CHAIN — do not mix a
 * Sepolia-only wallet with Base/mainnet funding.
 */
export const FUNDING_CHAIN_ID = 8453;

export function fundingCaip2(): `eip155:${number}` {
  return `eip155:${FUNDING_CHAIN_ID}`;
}

export function fundingWalletChain(): string {
  return `EIP155:${FUNDING_CHAIN_ID}`;
}

export function fundingUsdcAddress(): `0x${string}` {
  return echoUsdcAddress();
}

export function fundingNetworkLabel(): string {
  return echoChain().name;
}
