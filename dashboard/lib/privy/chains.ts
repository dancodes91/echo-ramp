import { mainnet, sepolia } from 'viem/chains';

import { getPrivyChainId } from './env';

/** Circle USDC on Ethereum mainnet. */
export const USDC_MAINNET = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;

/** Circle USDC on Ethereum Sepolia. */
export const USDC_SEPOLIA = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' as const;

export const USDC_DECIMALS = 6;

export function echoChain() {
  return getPrivyChainId() === 1 ? mainnet : sepolia;
}

export function echoUsdcAddress(): `0x${string}` {
  return getPrivyChainId() === 1 ? USDC_MAINNET : USDC_SEPOLIA;
}

export function echoCaip2(): string {
  return `EIP155:${getPrivyChainId()}`;
}

export function echoNetworkLabel(): string {
  return getPrivyChainId() === 1 ? 'Ethereum' : 'Ethereum Sepolia';
}

export function echoExplorerAddressUrl(address: string): string {
  const host = getPrivyChainId() === 1 ? 'https://etherscan.io' : 'https://sepolia.etherscan.io';
  return `${host}/address/${address}`;
}

export function echoExplorerTxUrl(hash: string): string {
  const host = getPrivyChainId() === 1 ? 'https://etherscan.io' : 'https://sepolia.etherscan.io';
  return `${host}/tx/${hash}`;
}

export function echoFaucetUrl(): string | null {
  if (getPrivyChainId() === 1) {
    return null;
  }
  return 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia';
}

/**
 * Stripe card onramp does not support testnets. Even Privy sandbox credits
 * Circle USDC on Ethereum mainnet to the same Privy address used on Sepolia.
 */
export const FUNDING_CHAIN_ID = 1;

export function fundingCaip2(): `eip155:${number}` {
  return `eip155:${FUNDING_CHAIN_ID}`;
}

export function fundingWalletChain(): string {
  return `EIP155:${FUNDING_CHAIN_ID}`;
}

export function fundingUsdcAddress(): `0x${string}` {
  return USDC_MAINNET;
}

export function fundingNetworkLabel(): string {
  return 'Ethereum';
}
