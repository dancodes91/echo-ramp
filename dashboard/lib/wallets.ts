import type { PlatformWallet } from './platformApi';

export function isEvmChain(chain: string | null | undefined): boolean {
  return Boolean(chain && chain.toUpperCase().startsWith('EIP155:'));
}

export function preferAccountWallet(wallets: PlatformWallet[]): PlatformWallet | null {
  return wallets.find((wallet) => isEvmChain(wallet.chain)) ?? wallets[0] ?? null;
}
