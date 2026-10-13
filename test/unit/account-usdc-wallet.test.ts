import { describe, expect, it } from 'vitest';

import type { PlatformWallet } from '../../dashboard/lib/platformApi.js';
import { accountUsdcWallet, BASE_USDC_CHAIN } from '../../dashboard/lib/wallets.js';

function wallet(chain: string, address: string): PlatformWallet {
  return {
    id: address,
    address,
    chain,
    asset: chain.toLowerCase() === 'xrpl' ? 'RLUSD' : 'USDC',
    status: 'active',
  };
}

describe('accountUsdcWallet', () => {
  it('prefers the Base wallet when the account has several EVM wallets', () => {
    const base = wallet(BASE_USDC_CHAIN, '0x1111111111111111111111111111111111111111');
    const ethereum = wallet('eip155:1', '0x2222222222222222222222222222222222222222');
    expect(accountUsdcWallet([ethereum, base])).toEqual(base);
  });

  it('uses another EVM wallet when Base is missing', () => {
    const ethereum = wallet('EIP155:1', '0x2222222222222222222222222222222222222222');
    expect(accountUsdcWallet([ethereum])).toEqual(ethereum);
  });

  it('returns none when the account only has an XRPL wallet', () => {
    const xrpl = wallet('XRPL', 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe');
    expect(accountUsdcWallet([xrpl])).toBeNull();
    expect(accountUsdcWallet([])).toBeNull();
  });
});
