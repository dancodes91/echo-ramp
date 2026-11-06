/**
 * Same-chain and cross-chain swaps through Privy wallet actions.
 *
 * Quotes are persisted as `created` wallet actions so execute replays the
 * exact quoted params instead of silently re-quoting a different pair.
 */
import { AppError } from '../errors/app.error.js';
import { moneyFromDecimalString } from '../domain/money.js';
import { CHAIN_BASE, primaryChain } from '../lib/chains.js';
import { getPrivySwapAdapter } from '../adapters/privy/privy-swap.adapter.js';
import {
  mapDefiActionStatus,
  PROVIDER,
  resolveDefiAsset,
  type PrivyDefiWebhookEvent,
} from '../adapters/privy/privy-defi-map.js';
import { walletActionsRepo } from '../db/repositories/wallet-actions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { MovementCapability, MovementStatus, WalletAction, WalletActionKind } from '../types/index.js';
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
import { AccountAccessRole } from '../types/index.js';

export class SwapError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'SwapError';
  }
}

export interface QuoteSwapInput {
  readonly userId: string;
  readonly accountId: string;
  readonly fromAsset: string;
  readonly fromChain?: string;
  readonly toAsset: string;
  readonly toChain?: string;
  readonly amount: string;
  readonly amountSide: 'from' | 'to';
  readonly slippageBps: number;
}

export interface ExecuteSwapInput {
  readonly userId: string;
  readonly accountId: string;
  readonly quoteId: string;
  readonly userToken: string;
  readonly idempotencyKey: string;
}

function settlementChain(requested?: string): string {
  if (requested) {
    return requested;
  }
  const chain = primaryChain();
  return chain.isTestnet ? CHAIN_BASE : chain.caip2;
}

function assertQuoteFresh(action: WalletAction): void {
  const expiresAt = action.metadata.expires_at;
  if (typeof expiresAt === 'string' && new Date(expiresAt).getTime() <= Date.now()) {
    throw new SwapError('quote_expired', 'This swap quote has expired. Request a new one.', 409);
  }
}

export class SwapService {
  async quote(input: QuoteSwapInput): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability: MovementCapability.CryptoOut,
    });
    const fromChain = settlementChain(input.fromChain);
    const toChain = settlementChain(input.toChain ?? input.fromChain);
    const from = resolveDefiAsset({ asset: input.fromAsset, chain: fromChain });
    const to = resolveDefiAsset({ asset: input.toAsset, chain: toChain });
    const amount = moneyFromDecimalString(
      input.amount,
      input.amountSide === 'from' ? from.decimals : to.decimals,
      input.amountSide === 'from' ? from.symbol : to.symbol,
    );

    const quote = await getPrivySwapAdapter().quoteSwap({
      walletRef: { provider: PROVIDER, id: wallet.externalWalletId },
      from: { asset: from.symbol, decimals: from.decimals, chain: from.chain },
      to: { asset: to.symbol, decimals: to.decimals, chain: to.chain },
      fromAmount: input.amountSide === 'from' ? amount : undefined,
      toAmount: input.amountSide === 'to' ? amount : undefined,
      slippageBps: input.slippageBps,
    });

    const created = await walletActionsRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      walletId: wallet.id,
      provider: PROVIDER,
      kind: WalletActionKind.Swap,
      chain: from.chain,
      amount: quote.fromAmount,
      targetAmount: quote.toAmount,
      targetChain: to.chain,
      status: MovementStatus.Created,
      metadata: {
        quote_ref: quote.ref.id,
        provider_token: quote.providerToken,
        slippage_bps: input.slippageBps,
        amount_side: input.amountSide,
        minimum_received: quote.minimumReceived.base.toString(),
        expires_at: quote.expiresAt?.toISOString() ?? null,
        retryable: false,
      },
    });
    return toWalletActionView(created);
  }

  async execute(input: ExecuteSwapInput): Promise<WalletActionView> {
    await businessStandingService.requireBusinessMovement(input.accountId);
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability: MovementCapability.CryptoOut,
    });
    if (!input.userToken) {
      throw new SwapError('user_authorization_required', 'A Privy user access token is required to swap', 403);
    }

    const existing = await walletActionsRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      return toWalletActionView(existing);
    }

    const quoteAction = await walletActionsRepo.findById(input.quoteId);
    if (!quoteAction || quoteAction.accountId !== input.accountId || quoteAction.kind !== WalletActionKind.Swap) {
      throw new SwapError('quote_not_found', 'Swap quote was not found', 404);
    }
    if (quoteAction.status !== MovementStatus.Created) {
      return toWalletActionView(quoteAction);
    }
    assertQuoteFresh(quoteAction);
    if (!quoteAction.amount || !quoteAction.targetAmount) {
      throw new SwapError('quote_incomplete', 'Swap quote is missing amounts', 409);
    }

    const providerToken =
      typeof quoteAction.metadata.provider_token === 'string' ? quoteAction.metadata.provider_token : null;
    const slippageBps =
      typeof quoteAction.metadata.slippage_bps === 'number' ? quoteAction.metadata.slippage_bps : null;

    let remote;
    try {
      remote = await getPrivySwapAdapter().executeSwap({
        walletRef: { provider: PROVIDER, id: wallet.externalWalletId },
        quote: {
          ref: { provider: PROVIDER, id: String(quoteAction.metadata.quote_ref ?? quoteAction.id) },
          fromAmount: quoteAction.amount,
          toAmount: quoteAction.targetAmount,
          minimumReceived: quoteAction.targetAmount,
          feeAmount: null,
          expiresAt: quoteAction.metadata.expires_at
            ? new Date(String(quoteAction.metadata.expires_at))
            : null,
          providerToken,
        },
        authorization: { userToken: input.userToken },
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error) {
      const failed = await applyWalletActionStatus(quoteAction, {
        target: MovementStatus.Failed,
        reason: 'provider_rejected',
        providerStatus: 'failed',
        failureReason: error instanceof Error ? error.message : 'swap_submit_failed',
        metadata: { ...quoteAction.metadata, retryable: false, outcome: 'unknown' },
      });
      return toWalletActionView(failed);
    }

    const mapped = mapDefiActionStatus(remote.providerStatus);
    const next = await applyWalletActionStatus(quoteAction, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.fromAmount,
      targetAmount: remote.toAmount,
      failureReason: remote.failureReason,
      metadata: {
        ...quoteAction.metadata,
        idempotency_key: input.idempotencyKey,
        ...(slippageBps !== null ? { slippage_bps: slippageBps } : {}),
        retryable: false,
      },
    });
    await enqueueWalletActionPoll(next);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'swap.executed',
      resourceType: 'wallet_action',
      resourceId: next.id,
      changes: { provider_action_id: remote.ref.id, status: next.status },
    });
    return toWalletActionView(next);
  }

  async get(input: { userId: string; accountId: string; actionId: string }): Promise<WalletActionView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const action = await walletActionsRepo.findById(input.actionId);
    if (!action || action.accountId !== input.accountId || action.kind !== WalletActionKind.Swap) {
      throw new SwapError('swap_not_found', 'Swap was not found', 404);
    }
    return toWalletActionView(action);
  }

  async list(input: { userId: string; accountId: string }): Promise<readonly WalletActionView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const rows = await walletActionsRepo.listByAccountId(input.accountId, WalletActionKind.Swap);
    return rows.map(toWalletActionView);
  }

  async refresh(actionId: string): Promise<WalletAction | null> {
    const action = await walletActionsRepo.findById(actionId);
    if (!action || action.kind !== WalletActionKind.Swap || !action.providerActionId) {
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
    const remote = await getPrivySwapAdapter().getSwapForWallet(wallet.externalWalletId, action.providerActionId);
    if (!remote) {
      return action;
    }
    const mapped = mapDefiActionStatus(remote.providerStatus);
    return applyWalletActionStatus(action, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: remote.providerStatus,
      providerActionId: remote.ref.id,
      amount: remote.fromAmount,
      targetAmount: remote.toAmount,
      failureReason: remote.failureReason,
      metadata: { ...action.metadata, retryable: false },
    });
  }

  async applyPrivyEvent(event: PrivyDefiWebhookEvent): Promise<boolean> {
    if (event.kind !== 'swap') {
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
        kind: WalletActionKind.Swap,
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

export const swapService = new SwapService();
