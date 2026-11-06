/**
 * Privy Earn: vault catalogue, positions, deposit, withdraw and incentive claim.
 *
 * Positions are snapshots of what Privy reports. Principal is net deposits;
 * balance is redeemable value. Yield is derived, never stored as a promise.
 */
import { AdapterError } from '../adapters/adapter.types.js';
import { AppError } from '../errors/app.error.js';
import { formatMoney, moneyFromDecimalString } from '../domain/money.js';
import type { LendingAction, LendingPosition, LendingVault } from '../adapters/contracts/lending.provider.js';
import {
  getPrivyEarnAdapter,
  STUB_EARN_VAULT_ID,
} from '../adapters/privy/privy-earn.adapter.js';
import {
  mapDefiActionStatus,
  PROVIDER,
  type PrivyDefiWebhookEvent,
} from '../adapters/privy/privy-defi-map.js';
import { earnPositionsRepo } from '../db/repositories/earn-positions.repo.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import {
  AccountAccessRole,
  EarnPosition,
  EarnPositionStatus,
  MovementCapability,
  MovementStatus,
  WalletAction,
  WalletActionKind,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { auditService } from './audit.service.js';
import { requirePrivyMoneyContext } from './privy-account-context.js';
import { businessStandingService } from './business-standing.service.js';
import {
  applyWalletActionStatus,
  enqueueWalletActionPoll,
  toWalletActionView,
  type WalletActionView,
} from './wallet-action-lifecycle.js';

export class EarnError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'EarnError';
  }
}

export interface EarnVaultView {
  readonly id: string;
  readonly protocol: string;
  readonly name: string;
  readonly asset: string;
  readonly decimals: number;
  readonly chain: string;
  readonly apy_bps: number | null;
  readonly apy_observed_at: string;
  readonly minimum_deposit: string | null;
  readonly available_liquidity_usd: string | null;
}

export interface EarnPositionView {
  readonly id: string;
  readonly vault_id: string;
  readonly vault_name: string | null;
  readonly protocol: string;
  readonly chain: string;
  readonly asset: string;
  readonly decimals: number;
  readonly principal: string;
  readonly balance: string;
  readonly yield_amount: string;
  readonly apy_bps: number | null;
  readonly apy_observed_at: string | null;
  readonly status: EarnPositionStatus;
  readonly last_synced_at: string | null;
}

function kindForEvent(kind: PrivyDefiWebhookEvent['kind']): WalletActionKind | null {
  if (kind === 'earn_deposit') {
    return WalletActionKind.EarnDeposit;
  }
  if (kind === 'earn_withdraw') {
    return WalletActionKind.EarnWithdraw;
  }
  if (kind === 'incentive_claim') {
    return WalletActionKind.IncentiveClaim;
  }
  return null;
}

function toVaultView(vault: LendingVault): EarnVaultView {
  return {
    id: vault.ref.id,
    protocol: vault.protocol,
    name: vault.name,
    asset: vault.asset.asset,
    decimals: vault.asset.decimals,
    chain: vault.asset.chain,
    apy_bps: vault.apyBps,
    apy_observed_at: vault.apyObservedAt.toISOString(),
    minimum_deposit: vault.minimumDeposit ? formatMoney(vault.minimumDeposit) : null,
    available_liquidity_usd: vault.availableLiquidityUsd,
  };
}

function toPositionView(position: EarnPosition): EarnPositionView {
  const yieldBase = position.balance.base - position.principal.base;
  return {
    id: position.id,
    vault_id: position.vaultRef,
    vault_name: position.vaultName,
    protocol: position.protocol,
    chain: position.chain,
    asset: position.principal.asset,
    decimals: position.principal.decimals,
    principal: formatMoney(position.principal),
    balance: formatMoney(position.balance),
    yield_amount: formatMoney({
      base: yieldBase < 0n ? 0n : yieldBase,
      decimals: position.balance.decimals,
      asset: position.balance.asset,
    }),
    apy_bps: position.apyBps,
    apy_observed_at: position.apyObservedAt?.toISOString() ?? null,
    status: position.status,
    last_synced_at: position.lastSyncedAt?.toISOString() ?? null,
  };
}

export class EarnService {
  async listVaults(input: { userId: string; accountId: string; asset?: string }): Promise<readonly EarnVaultView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const vaults = await getPrivyEarnAdapter().listVaults(
      input.asset ? { asset: { asset: input.asset.toUpperCase(), decimals: 6, chain: '' } } : {},
    );
    return vaults.map((vault) => toVaultView(vault));
  }

  async getVault(input: { userId: string; accountId: string; vaultId: string }): Promise<EarnVaultView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const vault = await getPrivyEarnAdapter().getVault(input.vaultId);
    if (!vault) {
      throw new EarnError('vault_not_found', 'Earn vault was not found', 404);
    }
    return toVaultView(vault);
  }

  async listPositions(input: { userId: string; accountId: string }): Promise<readonly EarnPositionView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    try {
      await this.refreshAccountPositions(input);
    } catch (error) {
      // Listing must still return the last snapshot if Privy is unreachable.
      if (!(error instanceof AdapterError) && !(error instanceof AppError && error.statusCode >= 500)) {
        throw error;
      }
    }
    const rows = await earnPositionsRepo.listByAccountId(input.accountId);
    return rows.map(toPositionView);
  }

  async deposit(input: {
    userId: string;
    accountId: string;
    vaultId: string;
    amount: string;
    userToken: string;
    idempotencyKey: string;
  }): Promise<WalletActionView> {
    return this.submit({ ...input, kind: WalletActionKind.EarnDeposit });
  }

  async withdraw(input: {
    userId: string;
    accountId: string;
    vaultId: string;
    amount: string;
    userToken: string;
    idempotencyKey: string;
  }): Promise<WalletActionView> {
    return this.submit({ ...input, kind: WalletActionKind.EarnWithdraw });
  }

  async claim(input: {
    userId: string;
    accountId: string;
    vaultId: string;
    userToken: string;
    idempotencyKey: string;
  }): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability: MovementCapability.CryptoIn,
    });
    if (!input.userToken) {
      throw new EarnError('user_authorization_required', 'A Privy user access token is required to claim', 403);
    }
    const existing = await walletActionsRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      return toWalletActionView(existing);
    }
    const vault = await getPrivyEarnAdapter().getVault(input.vaultId);
    if (!vault) {
      throw new EarnError('vault_not_found', 'Earn vault was not found', 404);
    }
    const created = await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: PROVIDER,
      kind: WalletActionKind.IncentiveClaim,
      chain: vault.asset.chain,
      status: MovementStatus.Created,
      idempotencyKey: input.idempotencyKey,
      metadata: { vault_id: vault.ref.id, retryable: false },
    });
    let remote;
    try {
      remote = await getPrivyEarnAdapter().claimIncentives({
        walletRef: { provider: PROVIDER, id: wallet.externalWalletId },
        vault: vault.ref,
        authorization: { userToken: input.userToken },
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error) {
      const failed = await applyWalletActionStatus(created, {
        target: MovementStatus.Failed,
        reason: 'provider_rejected',
        providerStatus: 'failed',
        failureReason: error instanceof Error ? error.message : 'claim_submit_failed',
        metadata: { ...created.metadata, retryable: false },
      });
      return toWalletActionView(failed);
    }
    return this.finalise(created, remote, input.userId);
  }

  async getAction(input: { userId: string; accountId: string; actionId: string }): Promise<WalletActionView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const action = await walletActionsRepo.findById(input.actionId);
    if (
      !action ||
      action.accountId !== input.accountId ||
      (action.kind !== WalletActionKind.EarnDeposit &&
        action.kind !== WalletActionKind.EarnWithdraw &&
        action.kind !== WalletActionKind.IncentiveClaim)
    ) {
      throw new EarnError('action_not_found', 'Earn action was not found', 404);
    }
    return toWalletActionView(action);
  }

  async refresh(actionId: string): Promise<WalletAction | null> {
    const action = await walletActionsRepo.findById(actionId);
    if (
      !action ||
      (action.kind !== WalletActionKind.EarnDeposit &&
        action.kind !== WalletActionKind.EarnWithdraw &&
        action.kind !== WalletActionKind.IncentiveClaim) ||
      !action.providerActionId
    ) {
      return action;
    }
    if (
      action.status === MovementStatus.Confirmed ||
      action.status === MovementStatus.Failed ||
      action.status === MovementStatus.Cancelled ||
      action.status === MovementStatus.Expired
    ) {
      return action;
    }
    const wallet = action.walletId ? await walletsRepo.findById(action.walletId) : null;
    if (!wallet?.externalWalletId) {
      return action;
    }
    const remote = await getPrivyEarnAdapter().getActionForWallet(wallet.externalWalletId, action.providerActionId);
    if (!remote) {
      return action;
    }
    const mapped = mapDefiActionStatus(remote.providerStatus);
    const next = await applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.amount,
      failureReason: remote.failureReason,
      metadata: { ...action.metadata, retryable: false },
    });
    if (next.status === MovementStatus.Confirmed) {
      await this.syncPosition(next);
    }
    return next;
  }

  async applyPrivyEvent(event: PrivyDefiWebhookEvent): Promise<boolean> {
    const kind = kindForEvent(event.kind);
    if (!kind) {
      return false;
    }
    let action = await walletActionsRepo.findByProviderActionId(PROVIDER, event.actionId);
    if (!action && event.walletId) {
      const wallet = await walletsRepo.findByExternalWalletId(event.walletId);
      if (!wallet) {
        return false;
      }
      action = await walletActionsRepo.create({
        accountId: wallet.accountId,
        userId: wallet.userId,
        walletId: wallet.id,
        provider: PROVIDER,
        providerActionId: event.actionId,
        kind,
        chain: event.fromChain,
        amount: event.fromAmount,
        status: MovementStatus.Created,
        metadata: { vault_id: event.vaultId },
      });
    }
    if (!action) {
      return false;
    }
    const mapped = mapDefiActionStatus(event.stage);
    const next = await applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: event.stage,
      providerActionId: event.actionId,
      amount: event.fromAmount ?? action.amount,
      txHash: event.txHash,
      failureReason: event.failureReason,
      metadata: { ...action.metadata, vault_id: event.vaultId ?? action.metadata.vault_id, retryable: event.retryable },
    });
    if (next.status === MovementStatus.Confirmed) {
      await this.syncPosition(next);
    }
    return true;
  }

  private async submit(input: {
    userId: string;
    accountId: string;
    vaultId: string;
    amount: string;
    userToken: string;
    idempotencyKey: string;
    kind: WalletActionKind.EarnDeposit | WalletActionKind.EarnWithdraw;
  }): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const capability =
      input.kind === WalletActionKind.EarnDeposit ? MovementCapability.CryptoOut : MovementCapability.CryptoIn;
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability,
    });
    if (!input.userToken) {
      throw new EarnError('user_authorization_required', 'A Privy user access token is required', 403);
    }
    const existing = await walletActionsRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      return toWalletActionView(existing);
    }
    const vault = await getPrivyEarnAdapter().getVault(input.vaultId);
    if (!vault) {
      throw new EarnError('vault_not_found', 'Earn vault was not found', 404);
    }
    const amount = moneyFromDecimalString(input.amount, vault.asset.decimals, vault.asset.asset);
    const created = await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: PROVIDER,
      kind: input.kind,
      chain: vault.asset.chain,
      amount,
      status: MovementStatus.Created,
      idempotencyKey: input.idempotencyKey,
      metadata: { vault_id: vault.ref.id, protocol: vault.protocol, vault_name: vault.name, retryable: false },
    });

    let remote;
    try {
      const payload = {
        walletRef: { provider: PROVIDER, id: wallet.externalWalletId as string },
        vault: vault.ref,
        amount,
        authorization: { userToken: input.userToken },
        idempotencyKey: input.idempotencyKey,
      };
      remote =
        input.kind === WalletActionKind.EarnDeposit
          ? await getPrivyEarnAdapter().deposit(payload)
          : await getPrivyEarnAdapter().withdraw(payload);
    } catch (error) {
      const failed = await applyWalletActionStatus(created, {
        target: MovementStatus.Failed,
        reason: 'provider_rejected',
        providerStatus: 'failed',
        failureReason: error instanceof Error ? error.message : 'earn_submit_failed',
        metadata: { ...created.metadata, retryable: false },
      });
      return toWalletActionView(failed);
    }
    return this.finalise(created, remote, input.userId);
  }

  private async finalise(
    created: WalletAction,
    remote: LendingAction,
    userId: string,
  ): Promise<WalletActionView> {
    const mapped = mapDefiActionStatus(remote.providerStatus);
    const next = await applyWalletActionStatus(created, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.amount,
      failureReason: remote.failureReason,
      metadata: { ...created.metadata, retryable: false },
    });
    await enqueueWalletActionPoll(next);
    if (next.status === MovementStatus.Confirmed) {
      await this.syncPosition(next);
    }
    await auditService.record({
      actorType: 'user',
      actorId: userId,
      action: `earn.${next.kind}`,
      resourceType: 'wallet_action',
      resourceId: next.id,
      changes: { provider_action_id: remote.ref.id, status: next.status },
    });
    return toWalletActionView(next);
  }

  private async syncPosition(action: WalletAction): Promise<void> {
    const vaultId = typeof action.metadata.vault_id === 'string' ? action.metadata.vault_id : null;
    if (!vaultId || !action.walletId) {
      return;
    }
    const wallet = await walletsRepo.findById(action.walletId);
    if (!wallet?.externalWalletId) {
      return;
    }
    const vault = await getPrivyEarnAdapter().getVault(vaultId);
    if (!vault) {
      return;
    }
    if (action.kind === WalletActionKind.EarnDeposit || action.kind === WalletActionKind.EarnWithdraw) {
      if (action.amount) {
        getPrivyEarnAdapter().applyStubFill(
          action.id,
          wallet.externalWalletId,
          vaultId,
          action.kind === WalletActionKind.EarnDeposit ? 'deposit' : 'withdraw',
          action.amount,
        );
      }
    }
    const remote = await getPrivyEarnAdapter().getPosition({
      walletRef: { provider: PROVIDER, id: wallet.externalWalletId },
      vault: vault.ref,
    });
    await this.persistPosition({
      accountId: action.accountId,
      userId: action.userId,
      walletId: action.walletId,
      vault,
      remote,
    });
  }

  private async refreshAccountPositions(input: {
    userId: string;
    accountId: string;
  }): Promise<void> {
    const wallet = await walletsRepo.findPrimaryEvmByAccountId(input.accountId);
    if (!wallet?.externalWalletId) {
      return;
    }
    const vaults = await getPrivyEarnAdapter().listVaults({});
    for (const vault of vaults) {
      const existing = await earnPositionsRepo.findByVault(input.accountId, PROVIDER, vault.ref.id);
      const remote = await getPrivyEarnAdapter().getPosition({
        walletRef: { provider: PROVIDER, id: wallet.externalWalletId },
        vault: vault.ref,
      });
      if (!remote && !existing) {
        continue;
      }
      await this.persistPosition({
        accountId: input.accountId,
        userId: input.userId,
        walletId: wallet.id,
        vault,
        remote,
      });
    }
  }

  private async persistPosition(input: {
    accountId: string;
    userId: string;
    walletId: string;
    vault: LendingVault;
    remote: LendingPosition | null;
  }): Promise<void> {
    const closed = !input.remote || input.remote.balance.base === 0n;
    await earnPositionsRepo.upsert({
      accountId: input.accountId,
      userId: input.userId,
      walletId: input.walletId,
      provider: PROVIDER,
      protocol: input.vault.protocol,
      vaultRef: input.vault.ref.id,
      vaultName: input.vault.name,
      chain: input.vault.asset.chain,
      principal:
        input.remote?.principal ?? {
          base: 0n,
          decimals: input.vault.asset.decimals,
          asset: input.vault.asset.asset,
        },
      balance:
        input.remote?.balance ?? {
          base: 0n,
          decimals: input.vault.asset.decimals,
          asset: input.vault.asset.asset,
        },
      apyBps: input.vault.apyBps,
      apyObservedAt: input.vault.apyObservedAt,
      status: closed ? EarnPositionStatus.Closed : EarnPositionStatus.Active,
      providerSnapshot: {
        observed_at: input.remote?.observedAt.toISOString() ?? new Date().toISOString(),
      },
    });
  }
}

export const earnService = new EarnService();

export { STUB_EARN_VAULT_ID };
