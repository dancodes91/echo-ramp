import { describe, expect, it, vi } from 'vitest';

import { BalanceService } from '../../src/services/balance.service.js';
import type { UserWallet } from '../../src/types/index.js';

const wallet: UserWallet = {
  id: 'wallet-1',
  userId: 'user-1',
  accountId: 'account-1',
  address: '0x0000000000000000000000000000000000000001',
  chain: 'eip155:8453',
  asset: 'USDC',
  provider: 'privy',
  externalWalletId: 'privy-wallet-1',
  externalId: 'account-1',
  entityType: null,
  entityId: null,
  entityAssignedAt: null,
  createdAt: new Date(),
};

describe('BalanceService', () => {
  it('keeps multicall results as exact bigint Money values', async () => {
    const reader = vi.fn().mockResolvedValue([
      12_345_678_901_234_567_890n,
    ]);
    const service = new BalanceService(reader, 10_000);

    const balances = await service.getWalletBalances(wallet);

    expect(reader).toHaveBeenCalledOnce();
    expect(balances[0]?.amount.base).toBe(12_345_678_901_234_567_890n);
    expect(balances[0]?.amount.decimals).toBe(6);
    expect(balances[0]?.amount.asset).toBe('USDC');
  });

  it('uses a short-lived cache and invalidates it by wallet', async () => {
    const reader = vi.fn().mockResolvedValue([1n]);
    const service = new BalanceService(reader, 10_000);

    await service.getWalletBalances(wallet);
    await service.getWalletBalances(wallet);
    expect(reader).toHaveBeenCalledTimes(1);

    service.invalidateWallet(wallet.id);
    await service.getWalletBalances(wallet);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it('fails closed when a multicall result is missing', async () => {
    const service = new BalanceService(async () => [], 10_000);
    await expect(service.getWalletBalances(wallet)).rejects.toMatchObject({
      code: 'balance_schema_mismatch',
      statusCode: 503,
    });
  });
});
