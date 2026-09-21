/**
 * Exact ERC-20 balances for a Rheza account.
 *
 * Reads are batched per chain with viem multicall. Values stay bigint from RPC
 * through the Money domain type; this service never formats or rounds them.
 */
import { createPublicClient, erc20Abi, http, type Address } from 'viem';

import { config } from '../config/index.js';
import { money, type Money } from '../domain/money.js';
import { AppError } from '../errors/app.error.js';
import { enabledChains, hasRpcUrl, requireRpcUrl, toViemChain, type ChainId } from '../lib/chains.js';
import { listTokens, type TokenDefinition } from '../lib/tokens.js';
import type { UserWallet } from '../types/index.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { accountService } from './account.service.js';
import { AccountAccessRole } from '../types/index.js';

export interface AccountTokenBalance {
  readonly walletId: string;
  readonly walletAddress: string;
  readonly chain: ChainId;
  readonly tokenAddress: string;
  readonly amount: Money;
  readonly observedAt: Date;
}

interface CacheEntry {
  readonly expiresAt: number;
  readonly balances: readonly AccountTokenBalance[];
}

export type ChainBalanceReader = (
  chain: ChainId,
  wallet: UserWallet,
  tokens: readonly TokenDefinition[],
) => Promise<readonly bigint[]>;

async function readViaMulticall(
  chain: ChainId,
  wallet: UserWallet,
  tokens: readonly TokenDefinition[],
): Promise<readonly bigint[]> {
  if (!hasRpcUrl(chain)) {
    throw new BalanceError('rpc_not_configured', `No RPC is configured for ${chain}`, 503);
  }

  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(requireRpcUrl(chain)),
  });
  const results = await client.multicall({
      allowFailure: true,
      contracts: tokens.map((token) => ({
        abi: erc20Abi,
        address: token.address as Address,
        functionName: 'balanceOf' as const,
        args: [wallet.address as Address],
      })),
    }).catch(() => {
      // RPC URLs often contain credentials. Do not let a transport exception
      // carrying that URL reach request logs or API responses.
      throw new BalanceError('balance_rpc_unavailable', `Balance RPC unavailable for ${chain}`, 503);
    });

  return results.map((result, index) => {
    if (result.status !== 'success' || typeof result.result !== 'bigint') {
      throw new BalanceError(
        'balance_read_failed',
        `Could not read ${tokens[index]?.symbol ?? 'token'} balance on ${chain}`,
        503,
      );
    }
    return result.result;
  });
}

export class BalanceService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly reader: ChainBalanceReader = readViaMulticall,
    private readonly ttlMs = config.EVM_BALANCE_CACHE_TTL_MS,
  ) {}

  async getAccountBalances(input: {
    userId: string;
    accountId: string;
  }): Promise<readonly AccountTokenBalance[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const wallet = await walletsRepo.findPrimaryEvmByAccountId(input.accountId);
    if (!wallet) {
      return [];
    }
    return this.getWalletBalances(wallet);
  }

  async getWalletBalances(wallet: UserWallet): Promise<readonly AccountTokenBalance[]> {
    const key = `${wallet.id}:${wallet.address.toLowerCase()}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.balances;
    }

    const observedAt = new Date();
    const balances: AccountTokenBalance[] = [];
    for (const chain of enabledChains()) {
      const tokens = listTokens(chain.caip2);
      if (tokens.length === 0) {
        continue;
      }
      const values = await this.reader(chain.caip2, wallet, tokens);
      if (values.length !== tokens.length) {
        throw new BalanceError('balance_schema_mismatch', 'Balance reader returned the wrong result count', 503);
      }
      tokens.forEach((token, index) => {
        balances.push({
          walletId: wallet.id,
          walletAddress: wallet.address,
          chain: chain.caip2,
          tokenAddress: token.address,
          amount: money(values[index]!, token.decimals, token.symbol),
          observedAt,
        });
      });
    }

    this.cache.set(key, { expiresAt: Date.now() + this.ttlMs, balances });
    return balances;
  }

  invalidateWallet(walletId: string): void {
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${walletId}:`)) {
        this.cache.delete(key);
      }
    }
  }

  clear(): void {
    this.cache.clear();
  }
}

export class BalanceError extends AppError {
  constructor(code: string, message: string, statusCode: number) {
    super(code, message, statusCode);
    this.name = 'BalanceError';
  }
}

export const balanceService = new BalanceService();
