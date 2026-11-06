/**
 * Privy wallet transfers: same-chain sends and cross-chain / cross-asset bridges.
 *
 * Session-based XRPL transfers stay in `transfer.service.ts`. This path moves
 * value from the user's own Privy wallet to an address they name.
 */
import { AppError } from '../errors/app.error.js';
import { moneyFromDecimalString } from '../domain/money.js';
import { CHAIN_BASE, primaryChain } from '../lib/chains.js';
import { isValidEvmAddress } from '../lib/evm-address.js';
import {
  getPrivyTransferAdapter,
  isCrossChainOrAsset,
} from '../adapters/privy/privy-transfer.adapter.js';
import {
  mapDefiActionStatus,
  PROVIDER,
  resolveDefiAsset,
  type PrivyAmountType,
  type PrivyDefiWebhookEvent,
} from '../adapters/privy/privy-defi-map.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import {
  AccountAccessRole,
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

export class WalletTransferError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'WalletTransferError';
  }
}

export interface QuoteWalletTransferInput {
  readonly userId: string;
  readonly accountId: string;
  readonly amount: string;
  readonly asset: string;
  readonly chain?: string;
  readonly toAddress: string;
  readonly destinationChain?: string;
  readonly destinationAsset?: string;
  readonly amountType?: PrivyAmountType;
  readonly slippageBps?: number;
}

export interface ExecuteWalletTransferInput {
  readonly userId: string;
  readonly accountId: string;
  readonly userToken: string;
  readonly idempotencyKey: string;
  readonly quoteId?: string;
  readonly amount?: string;
  readonly asset?: string;
  readonly chain?: string;
  readonly toAddress?: string;
}

function settlementChain(requested?: string): string {
  if (requested) {
    return requested;
  }
  const chain = primaryChain();
  return chain.isTestnet ? CHAIN_BASE : chain.caip2;
}

function assertAddress(address: string): void {
  if (!isValidEvmAddress(address)) {
    throw new WalletTransferError('invalid_destination', 'Destination must be a 20-byte EVM address', 422);
  }
}

export class WalletTransferService {
  async quote(input: QuoteWalletTransferInput): Promise<WalletActionView> {
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability: MovementCapability.CryptoOut,
    });
    assertAddress(input.toAddress);
    const fromChain = settlementChain(input.chain);
    const toChain = settlementChain(input.destinationChain ?? input.chain);
    const from = resolveDefiAsset({ asset: input.asset, chain: fromChain });
    const to = resolveDefiAsset({
      asset: input.destinationAsset ?? input.asset,
      chain: toChain,
    });
    if (!isCrossChainOrAsset(from, to)) {
      throw new WalletTransferError(
        'quote_not_required',
        'Same-chain same-asset transfers can be executed without a quote',
        422,
      );
    }
    const amountType = input.amountType ?? 'exact_input';
    const amount = moneyFromDecimalString(
      input.amount,
      amountType === 'exact_output' ? to.decimals : from.decimals,
      amountType === 'exact_output' ? to.symbol : from.symbol,
    );
    const quote = await getPrivyTransferAdapter().quoteTransfer({
      walletId: wallet.externalWalletId,
      from,
      to,
      amount,
      destinationAddress: input.toAddress,
      amountType,
      slippageBps: input.slippageBps,
    });

    const created = await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: PROVIDER,
      kind: WalletActionKind.Transfer,
      chain: from.chain,
      amount: quote.fromAmount,
      targetAmount: quote.toAmount,
      targetChain: to.chain,
      status: MovementStatus.Created,
      metadata: {
        destination_address: input.toAddress,
        amount_type: amountType,
        slippage_bps: input.slippageBps ?? null,
        provider_token: quote.providerToken,
        expires_at: quote.expiresAt?.toISOString() ?? null,
        fee_usd: quote.feeUsd,
        retryable: false,
      },
    });
    return toWalletActionView(created);
  }

  async execute(input: ExecuteWalletTransferInput): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability: MovementCapability.CryptoOut,
    });
    if (!input.userToken) {
      throw new WalletTransferError(
        'user_authorization_required',
        'A Privy user access token is required to transfer',
        403,
      );
    }

    const existing = await walletActionsRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      return toWalletActionView(existing);
    }

    let action: WalletAction;
    let from = resolveDefiAsset({ asset: input.asset ?? 'USDC', chain: settlementChain(input.chain) });
    let to = from;
    let destinationAddress = input.toAddress ?? '';
    let amount = input.amount
      ? moneyFromDecimalString(input.amount, from.decimals, from.symbol)
      : null;
    let amountType: PrivyAmountType = 'exact_input';
    let slippageBps: number | undefined;

    if (input.quoteId) {
      const quoted = await walletActionsRepo.findById(input.quoteId);
      if (!quoted || quoted.accountId !== input.accountId || quoted.kind !== WalletActionKind.Transfer) {
        throw new WalletTransferError('quote_not_found', 'Transfer quote was not found', 404);
      }
      if (quoted.status !== MovementStatus.Created) {
        return toWalletActionView(quoted);
      }
      const expiresAt = quoted.metadata.expires_at;
      if (typeof expiresAt === 'string' && new Date(expiresAt).getTime() <= Date.now()) {
        throw new WalletTransferError('quote_expired', 'This transfer quote has expired. Request a new one.', 409);
      }
      action = quoted;
      from = resolveDefiAsset({
        asset: quoted.amount?.asset ?? 'USDC',
        chain: quoted.chain ?? settlementChain(),
      });
      to = resolveDefiAsset({
        asset: quoted.targetAmount?.asset ?? from.symbol,
        chain: quoted.targetChain ?? from.chain,
      });
      destinationAddress = String(quoted.metadata.destination_address ?? '');
      amount = quoted.amount;
      amountType = quoted.metadata.amount_type === 'exact_output' ? 'exact_output' : 'exact_input';
      slippageBps = typeof quoted.metadata.slippage_bps === 'number' ? quoted.metadata.slippage_bps : undefined;
    } else {
      if (!input.amount || !input.toAddress) {
        throw new WalletTransferError(
          'transfer_params_required',
          'A quote id or amount and destination address are required',
          422,
        );
      }
      assertAddress(input.toAddress);
      destinationAddress = input.toAddress;
      action = await walletActionsRepo.create({
        accountId: input.accountId,
        userId: input.userId,
        walletId: wallet.id,
        provider: PROVIDER,
        kind: WalletActionKind.Transfer,
        chain: from.chain,
        amount,
        targetChain: to.chain,
        status: MovementStatus.Created,
        idempotencyKey: input.idempotencyKey,
        metadata: { destination_address: destinationAddress, retryable: false },
      });
    }

    if (!amount) {
      throw new WalletTransferError('amount_required', 'Transfer amount is missing', 422);
    }
    assertAddress(destinationAddress);

    let remote;
    try {
      remote = await getPrivyTransferAdapter().executeTransfer({
        walletId: wallet.externalWalletId,
        from,
        to,
        amount,
        destinationAddress,
        amountType,
        slippageBps,
        authorization: { userToken: input.userToken },
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error) {
      const failed = await applyWalletActionStatus(action, {
        target: MovementStatus.Failed,
        reason: 'provider_rejected',
        providerStatus: 'failed',
        failureReason: error instanceof Error ? error.message : 'transfer_submit_failed',
        metadata: { ...action.metadata, retryable: false, outcome: 'unknown' },
      });
      return toWalletActionView(failed);
    }

    const mapped = mapDefiActionStatus(remote.providerStatus);
    const next = await applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.fromAmount ?? amount,
      targetAmount: remote.toAmount,
      failureReason: remote.failureReason,
      metadata: {
        ...action.metadata,
        destination_address: destinationAddress,
        retryable: remote.retryable,
      },
    });
    await enqueueWalletActionPoll(next);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'wallet_transfer.executed',
      resourceType: 'wallet_action',
      resourceId: next.id,
      changes: { provider_action_id: remote.ref.id, status: next.status },
    });
    return toWalletActionView(next);
  }

  async get(input: { userId: string; accountId: string; actionId: string }): Promise<WalletActionView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const action = await walletActionsRepo.findById(input.actionId);
    if (!action || action.accountId !== input.accountId || action.kind !== WalletActionKind.Transfer) {
      throw new WalletTransferError('transfer_not_found', 'Transfer was not found', 404);
    }
    return toWalletActionView(action);
  }

  async list(input: { userId: string; accountId: string }): Promise<readonly WalletActionView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const rows = await walletActionsRepo.listByAccountId(input.accountId, WalletActionKind.Transfer);
    return rows.map(toWalletActionView);
  }

  async refresh(actionId: string): Promise<WalletAction | null> {
    const action = await walletActionsRepo.findById(actionId);
    if (!action || action.kind !== WalletActionKind.Transfer || !action.providerActionId) {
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
    const remote = await getPrivyTransferAdapter().getTransfer(wallet.externalWalletId, action.providerActionId);
    if (!remote) {
      return action;
    }
    const mapped = mapDefiActionStatus(remote.providerStatus);
    return applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.fromAmount ?? action.amount,
      targetAmount: remote.toAmount ?? action.targetAmount,
      failureReason: remote.failureReason,
      metadata: { ...action.metadata, retryable: remote.retryable },
    });
  }

  async applyPrivyEvent(event: PrivyDefiWebhookEvent): Promise<boolean> {
    if (event.kind !== 'transfer') {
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
        kind: WalletActionKind.Transfer,
        chain: event.fromChain,
        amount: event.fromAmount,
        targetAmount: event.toAmount,
        targetChain: event.toChain,
        status: MovementStatus.Created,
      });
    }
    if (!action) {
      return false;
    }
    const mapped = mapDefiActionStatus(event.stage);
    await applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: event.stage,
      providerActionId: event.actionId,
      amount: event.fromAmount ?? action.amount,
      targetAmount: event.toAmount ?? action.targetAmount,
      txHash: event.txHash,
      failureReason: event.failureReason,
      metadata: { ...action.metadata, retryable: event.retryable },
    });
    return true;
  }
}

export const walletTransferService = new WalletTransferService();
