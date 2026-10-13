import type { PlatformWallet } from './platformApi';

/** USDC account-to-account sends are same-chain on Base. */
export const BASE_USDC_CHAIN = 'eip155:8453';

export function isEvmChain(chain: string | null | undefined): boolean {
  return Boolean(chain && chain.toUpperCase().startsWith('EIP155:'));
}

/**
 * Address that can receive USDC on Base. Prefer the Base wallet. Any other EVM
 * wallet is the same embedded address, so it can still receive on Base.
 * XRPL wallets are never used.
 */
export function accountUsdcWallet(wallets: readonly PlatformWallet[]): PlatformWallet | null {
  return findEvmWallet([...wallets], undefined, BASE_USDC_CHAIN);
}

export function findEvmWallet(
  wallets: PlatformWallet[],
  address?: string | null,
  preferChain?: string,
): PlatformWallet | null {
  const evm = wallets.filter((wallet) => isEvmChain(wallet.chain));
  const prefer = preferChain?.toUpperCase();
  if (address) {
    const lower = address.toLowerCase();
    const matched = evm.filter((wallet) => wallet.address.toLowerCase() === lower);
    if (prefer) {
      const preferred = matched.find((wallet) => wallet.chain.toUpperCase() === prefer);
      if (preferred) {
        return preferred;
      }
    }
    if (matched[0]) {
      return matched[0];
    }
  }
  if (prefer) {
    const preferred = evm.find((wallet) => wallet.chain.toUpperCase() === prefer);
    if (preferred) {
      return preferred;
    }
  }
  return evm[0] ?? null;
}

export function preferAccountWallet(wallets: PlatformWallet[]): PlatformWallet | null {
  return findEvmWallet(wallets) ?? wallets[0] ?? null;
}
