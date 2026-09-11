/**
 * Privy Earn: vault catalogue, positions, deposit, withdraw and incentive claim.
 *
 * Vault ids come from the Privy dashboard (`PRIVY_EARN_VAULT_IDS`). Aave and
 * Veda need sales enablement; stub mode serves a single Morpho USDC vault.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { isStubMode } from '../../lib/adapter-mode.js';
import { CHAIN_BASE } from '../../lib/chains.js';
import { requireToken } from '../../lib/tokens.js';
import { moneyFromBaseUnits, moneyFromDecimalString, type Money } from '../../domain/money.js';
import { MovementStatus } from '../../types/index.js';
import type {
  LendingAction,
  LendingActionInput,
  LendingPosition,
  LendingProvider,
  LendingVault,
} from '../contracts/lending.provider.js';
import type { AssetRef, ProviderRef, UserAuthorization } from '../contracts/common.js';
import { AdapterError } from '../adapter.types.js';
import { getPrivyClient, withUserAuthorization, type PrivyClient } from './privy.client.js';
import {
  encodePrivyPath,
  mapDefiActionStatus,
  parseDefiWebhook,
  PROVIDER,
  resolveDefiAsset,
  toEarnClaimChain,
  toPrivyBaseAmount,
  type PrivyDefiWebhookEvent,
} from './privy-defi-map.js';

const STUB_VAULT_ID = 'vault_stub_morpho_usdc';

const assetSchema = z.object({
  address: z.string().min(1),
  symbol: z.string().min(1),
  decimals: z.number().int().min(0).max(36),
});

const vaultSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    provider: z.string().min(1),
    vault_address: z.string().min(1),
    asset: assetSchema,
    caip2: z.string().min(1),
    user_apy: z.number().nullable().optional(),
    app_apy: z.number().nullable().optional(),
    tvl_usd: z.number().nullable().optional(),
    available_liquidity_usd: z.number().nullable().optional(),
    total_rewards_apr: z.number().optional(),
    available_fees: z.string().optional(),
  })
  .passthrough();

const positionSchema = z.object({
  asset: assetSchema,
  total_deposited: z.string().min(1),
  total_withdrawn: z.string().min(1),
  assets_in_vault: z.string().min(1),
  shares_in_vault: z.string().min(1),
});

const earnActionSchema = z
  .object({
    id: z.string().min(1),
    status: z.string().min(1),
    wallet_id: z.string().optional(),
    type: z.string().optional(),
    vault_id: z.string().optional(),
    raw_amount: z.string().optional(),
    amount: z.string().optional(),
    asset: z.string().optional(),
    decimals: z.number().optional(),
    share_amount: z.string().nullable().optional(),
    chain: z.string().optional(),
    caip2: z.string().optional(),
    rewards: z
      .array(
        z.object({
          token_address: z.string(),
          token_symbol: z.string().optional(),
          token_decimals: z.number().optional(),
          amount: z.string(),
        }),
      )
      .nullable()
      .optional(),
    failure_reason: z.union([z.string(), z.object({ message: z.string() }).passthrough()]).optional(),
  })
  .passthrough();

interface StubPosition {
  deposited: bigint;
  withdrawn: bigint;
}

const stubPositions = new Map<string, StubPosition>();
const stubActions = new Map<string, LendingAction>();
const stubVaultCache = new Map<string, LendingVault>();
const stubFilledActions = new Set<string>();

function positionKey(walletId: string, vaultId: string): string {
  return `${walletId}:${vaultId}`;
}

function stubVault(): LendingVault {
  const token = requireToken(CHAIN_BASE, 'USDC');
  return {
    ref: { provider: PROVIDER, id: STUB_VAULT_ID },
    protocol: 'morpho',
    name: 'Gauntlet USDC Prime',
    asset: { asset: token.symbol, decimals: token.decimals, chain: CHAIN_BASE },
    apyBps: 500,
    apyObservedAt: new Date(),
    minimumDeposit: moneyFromDecimalString('1', token.decimals, token.symbol),
    availableLiquidityUsd: null,
    withdrawalDelaySeconds: null,
  };
}

function mapVault(raw: z.infer<typeof vaultSchema>): LendingVault {
  return {
    ref: { provider: PROVIDER, id: raw.id },
    protocol: raw.provider,
    name: raw.name,
    asset: {
      asset: raw.asset.symbol.toUpperCase(),
      decimals: raw.asset.decimals,
      chain: raw.caip2,
    },
    apyBps: raw.user_apy ?? null,
    apyObservedAt: new Date(),
    minimumDeposit: null,
    availableLiquidityUsd:
      raw.available_liquidity_usd === null || raw.available_liquidity_usd === undefined
        ? null
        : String(raw.available_liquidity_usd),
    withdrawalDelaySeconds: null,
  };
}

function mapPosition(
  vault: ProviderRef,
  walletRef: ProviderRef,
  raw: z.infer<typeof positionSchema>,
): LendingPosition {
  const symbol = raw.asset.symbol.toUpperCase();
  const principalBase = BigInt(raw.total_deposited) - BigInt(raw.total_withdrawn);
  return {
    vault,
    walletRef,
    principal: moneyFromBaseUnits(principalBase < 0n ? 0n : principalBase, raw.asset.decimals, symbol),
    balance: moneyFromBaseUnits(raw.assets_in_vault, raw.asset.decimals, symbol),
    claimableIncentives: [],
    observedAt: new Date(),
  };
}

function mapAction(raw: z.infer<typeof earnActionSchema>, fallback: Money): LendingAction {
  const mapped = mapDefiActionStatus(raw.status);
  const decimals = raw.decimals ?? fallback.decimals;
  const asset = (raw.asset ?? fallback.asset).toUpperCase();
  const amount = raw.raw_amount
    ? moneyFromBaseUnits(raw.raw_amount, decimals, asset)
    : raw.amount
      ? moneyFromDecimalString(raw.amount, decimals, asset)
      : fallback;
  const failure =
    typeof raw.failure_reason === 'string'
      ? raw.failure_reason
      : raw.failure_reason && typeof raw.failure_reason === 'object'
        ? raw.failure_reason.message
        : null;
  return {
    ref: { provider: PROVIDER, id: raw.id },
    status: mapped.status,
    amount,
    txHash: null,
    failureReason: failure,
    availableAt: null,
    providerStatus: raw.status,
  };
}

function configuredVaultIds(): readonly string[] {
  return config.PRIVY_EARN_VAULT_IDS;
}

export class PrivyEarnAdapter implements LendingProvider {
  readonly provider = PROVIDER;

  constructor(
    private readonly client: PrivyClient = getPrivyClient(),
    private readonly stubMode = isStubMode(),
  ) {}

  async listVaults(input: { readonly asset?: AssetRef }): Promise<readonly LendingVault[]> {
    const vaults = await this.loadVaults();
    if (!input.asset) {
      return vaults;
    }
    return vaults.filter(
      (vault) =>
        vault.asset.asset === input.asset!.asset.toUpperCase() &&
        (!input.asset!.chain || vault.asset.chain === input.asset!.chain),
    );
  }

  async getVault(vaultId: string): Promise<LendingVault | null> {
    const vaults = await this.loadVaults();
    return vaults.find((vault) => vault.ref.id === vaultId) ?? null;
  }

  async getPosition(input: {
    readonly walletRef: ProviderRef;
    readonly vault: ProviderRef;
  }): Promise<LendingPosition | null> {
    const vault = await this.getVault(input.vault.id);
    if (!vault) {
      return null;
    }
    if (this.stubMode) {
      const stored = stubPositions.get(positionKey(input.walletRef.id, input.vault.id));
      if (!stored || stored.deposited === 0n) {
        return stored
          ? {
              vault: input.vault,
              walletRef: input.walletRef,
              principal: moneyFromBaseUnits(
                stored.deposited - stored.withdrawn < 0n ? 0n : stored.deposited - stored.withdrawn,
                vault.asset.decimals,
                vault.asset.asset,
              ),
              balance: moneyFromBaseUnits(
                stored.deposited - stored.withdrawn < 0n ? 0n : stored.deposited - stored.withdrawn,
                vault.asset.decimals,
                vault.asset.asset,
              ),
              claimableIncentives: [],
              observedAt: new Date(),
            }
          : null;
      }
      const principal = stored.deposited - stored.withdrawn;
      return {
        vault: input.vault,
        walletRef: input.walletRef,
        principal: moneyFromBaseUnits(principal < 0n ? 0n : principal, vault.asset.decimals, vault.asset.asset),
        balance: moneyFromBaseUnits(principal < 0n ? 0n : principal, vault.asset.decimals, vault.asset.asset),
        claimableIncentives: [],
        observedAt: new Date(),
      };
    }

    const raw = await this.client.request({
      method: 'GET',
      path: `/wallets/${encodePrivyPath(input.walletRef.id)}/earn/ethereum/vaults`,
      surface: 'earn',
      query: { vault_id: input.vault.id },
      schema: positionSchema,
    });
    if (raw.shares_in_vault === '0' && raw.assets_in_vault === '0' && raw.total_deposited === '0') {
      return null;
    }
    return mapPosition(input.vault, input.walletRef, raw);
  }

  async listPositions(input: { readonly walletRef: ProviderRef }): Promise<readonly LendingPosition[]> {
    const vaults = await this.loadVaults();
    const positions: LendingPosition[] = [];
    for (const vault of vaults) {
      const position = await this.getPosition({ walletRef: input.walletRef, vault: vault.ref });
      if (position && position.balance.base > 0n) {
        positions.push(position);
      }
    }
    return positions;
  }

  async deposit(input: LendingActionInput): Promise<LendingAction> {
    return this.submitEarnAction(input, 'deposit');
  }

  async withdraw(input: LendingActionInput): Promise<LendingAction> {
    return this.submitEarnAction(input, 'withdraw');
  }

  async claimIncentives(input: {
    readonly walletRef: ProviderRef;
    readonly vault: ProviderRef;
    readonly authorization: UserAuthorization;
    readonly idempotencyKey?: string;
  }): Promise<LendingAction> {
    const vault = await this.getVault(input.vault.id);
    if (!vault) {
      throw new AdapterError('Earn vault was not found', PROVIDER, 'vault_not_found', 404);
    }
    const idempotencyKey = input.idempotencyKey ?? `claim:${input.walletRef.id}:${vault.asset.chain}`;
    if (this.stubMode) {
      return this.stubAction(idempotencyKey, moneyFromBaseUnits(0n, vault.asset.decimals, vault.asset.asset));
    }
    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletRef.id)}/earn/ethereum/incentive/claim`,
      surface: 'earn',
      idempotencyKey,
      body: withUserAuthorization({ chain: toEarnClaimChain(vault.asset.chain) }, input.authorization),
      schema: earnActionSchema,
    });
    return mapAction(raw, moneyFromBaseUnits(0n, vault.asset.decimals, vault.asset.asset));
  }

  async getAction(ref: ProviderRef): Promise<LendingAction> {
    const existing = stubActions.get(ref.id);
    if (existing) {
      return existing;
    }
    throw new AdapterError('Earn action was not found', PROVIDER, 'not_found', 404);
  }

  async getActionForWallet(walletId: string, actionId: string): Promise<LendingAction | null> {
    if (this.stubMode) {
      return stubActions.get(actionId) ?? null;
    }
    try {
      const raw = await this.client.request({
        method: 'GET',
        path: `/wallets/${encodePrivyPath(walletId)}/actions/${encodePrivyPath(actionId)}`,
        schema: earnActionSchema,
      });
      const asset = resolveDefiAsset({
        asset: raw.asset ?? 'USDC',
        chain: raw.caip2 ?? CHAIN_BASE,
        decimals: raw.decimals,
      });
      return mapAction(raw, moneyFromBaseUnits(0n, asset.decimals, asset.symbol));
    } catch (error) {
      if (error instanceof AdapterError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  parseWebhook(payload: unknown): PrivyDefiWebhookEvent | null {
    const event = parseDefiWebhook(payload);
    if (!event) {
      return null;
    }
    if (event.kind === 'earn_deposit' || event.kind === 'earn_withdraw' || event.kind === 'incentive_claim') {
      return event;
    }
    return null;
  }

  applyStubFill(
    actionId: string,
    walletId: string,
    vaultId: string,
    kind: 'deposit' | 'withdraw',
    amount: Money,
  ): void {
    if (stubFilledActions.has(actionId)) {
      return;
    }
    stubFilledActions.add(actionId);
    const key = positionKey(walletId, vaultId);
    const current = stubPositions.get(key) ?? { deposited: 0n, withdrawn: 0n };
    if (kind === 'deposit') {
      stubPositions.set(key, { ...current, deposited: current.deposited + amount.base });
      return;
    }
    stubPositions.set(key, { ...current, withdrawn: current.withdrawn + amount.base });
  }

  private async submitEarnAction(
    input: LendingActionInput,
    kind: 'deposit' | 'withdraw',
  ): Promise<LendingAction> {
    const vault = await this.getVault(input.vault.id);
    if (!vault) {
      throw new AdapterError('Earn vault was not found', PROVIDER, 'vault_not_found', 404);
    }
    if (this.stubMode) {
      const action = this.stubAction(input.idempotencyKey, input.amount);
      return action;
    }
    const raw = await this.client.request({
      method: 'POST',
      path: `/wallets/${encodePrivyPath(input.walletRef.id)}/earn/ethereum/${kind}`,
      surface: 'earn',
      idempotencyKey: input.idempotencyKey,
      body: withUserAuthorization(
        {
          vault_id: input.vault.id,
          raw_amount: toPrivyBaseAmount(input.amount),
        },
        input.authorization,
      ),
      schema: earnActionSchema,
    });
    return mapAction(raw, input.amount);
  }

  private stubAction(idempotencyKey: string, amount: Money): LendingAction {
    const id = `earn_stub_${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 16)}`;
    const existing = stubActions.get(id);
    if (existing) {
      return existing;
    }
    const action: LendingAction = {
      ref: { provider: PROVIDER, id },
      status: MovementStatus.Pending,
      amount,
      txHash: null,
      failureReason: null,
      availableAt: null,
      providerStatus: 'pending',
    };
    stubActions.set(id, action);
    return action;
  }

  private async loadVaults(): Promise<readonly LendingVault[]> {
    if (this.stubMode) {
      const vault = stubVault();
      stubVaultCache.set(vault.ref.id, vault);
      const extras = configuredVaultIds()
        .filter((id) => id !== STUB_VAULT_ID)
        .map((id) => ({ ...vault, ref: { provider: PROVIDER, id }, name: `${vault.name} (${id})` }));
      return extras.length > 0 ? [vault, ...extras] : [vault];
    }

    const ids = configuredVaultIds();
    const vaults: LendingVault[] = [];
    for (const id of ids) {
      const raw = await this.client.request({
        method: 'GET',
        path: `/earn/ethereum/vaults/${encodePrivyPath(id)}`,
        surface: 'earn',
        schema: vaultSchema,
      });
      const mapped = mapVault(raw);
      stubVaultCache.set(mapped.ref.id, mapped);
      vaults.push(mapped);
    }
    return vaults;
  }
}

let instance: PrivyEarnAdapter | null = null;

export function getPrivyEarnAdapter(): PrivyEarnAdapter {
  if (!instance) {
    instance = new PrivyEarnAdapter();
  }
  return instance;
}

export function resetPrivyEarnAdapter(): void {
  instance = null;
  stubPositions.clear();
  stubActions.clear();
  stubVaultCache.clear();
  stubFilledActions.clear();
}

export function stubSettleEarn(actionId: string, status: 'succeeded' | 'rejected' | 'failed'): void {
  const existing = stubActions.get(actionId);
  if (!existing) {
    return;
  }
  stubActions.set(actionId, {
    ...existing,
    status: mapDefiActionStatus(status).status,
    providerStatus: status,
    failureReason: status === 'succeeded' ? null : status,
  });
}

export const STUB_EARN_VAULT_ID = STUB_VAULT_ID;
