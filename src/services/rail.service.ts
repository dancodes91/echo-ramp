/**
 * Corridor rail engine for Honeycoin. Phase 3a dispatches only to Honeycoin;
 * Avenia and OnMeta plug in later without changing these routes.
 *
 * Quotes are ours — Honeycoin has no reserved quote. Creates send a unique
 * externalReference and are never retried blindly (rule 17). Webhook payloads
 * are a hint: money state changes only after GET /transactions/{id}.
 */
import { randomUUID } from 'node:crypto';

import {
  getHoneycoinAdapter,
  type HoneycoinChargeDetails,
  type HoneycoinPayoutMethod,
} from '../adapters/honeycoin/honeycoin.adapter.js';
import { HoneycoinApiError } from '../adapters/honeycoin/honeycoin.client.js';
import {
  PROVIDER,
  mapHoneycoinStatus,
  normaliseHoneycoinCountry,
  serializeInstruction,
} from '../adapters/honeycoin/honeycoin-map.js';
import { isProviderEnabled } from '../adapters/registry.js';
import type { ProviderQuote } from '../adapters/contracts/common.js';
import type { RampMovement } from '../adapters/contracts/ramp.provider.js';
import { AdapterError } from '../adapters/adapter.types.js';
import { AppError } from '../errors/app.error.js';
import { formatMoney, moneyFromDecimalString, zeroMoney } from '../domain/money.js';
import { isStubMode } from '../lib/adapter-mode.js';
import { CHAIN_BASE } from '../lib/chains.js';
import { requireToken } from '../lib/tokens.js';
import { railOrdersRepo } from '../db/repositories/rail-orders.repo.js';
import { railQuotesRepo } from '../db/repositories/rail-quotes.repo.js';
import {
  AccountAccessRole,
  MovementCapability,
  MovementDirection,
  MovementStatus,
  RailQuoteStatus,
  type RailOrder,
  type RailQuote,
} from '../types/index.js';
import { accountService } from './account.service.js';
import { requirePrivyMoneyContext } from './privy-account-context.js';
import { applyRailOrderStatus, enqueueRailOrderPoll } from './rail-lifecycle.js';
import { auditService } from './audit.service.js';

export class RailError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'RailError';
  }
}

export interface RailQuoteView {
  readonly id: string;
  readonly provider: string;
  readonly direction: MovementDirection;
  readonly corridor: string;
  readonly fiat_amount: string;
  readonly fiat_currency: string;
  readonly fiat_decimals: number;
  readonly crypto_amount: string;
  readonly asset: string;
  readonly crypto_decimals: number;
  readonly chain: string;
  readonly rate_numerator: string;
  readonly rate_denominator: string;
  readonly expires_at: string;
  readonly status: RailQuoteStatus;
}

export interface RailOrderView {
  readonly id: string;
  readonly quote_id: string | null;
  readonly provider: string;
  readonly direction: MovementDirection;
  readonly corridor: string;
  readonly fiat_amount: string;
  readonly fiat_currency: string;
  readonly fiat_decimals: number;
  readonly crypto_amount: string;
  readonly asset: string;
  readonly crypto_decimals: number;
  readonly chain: string;
  readonly status: MovementStatus;
  readonly provider_status: string | null;
  readonly provider_ref: string | null;
  readonly external_reference: string;
  readonly instruction: Record<string, unknown>;
  readonly refund_tx_hash: string | null;
  readonly failure_reason: string | null;
  readonly expires_at: string | null;
  readonly created_at: string;
  readonly confirmed_at: string | null;
}

function assertHoneycoinReady(): void {
  if (!isStubMode() && !isProviderEnabled(PROVIDER)) {
    throw new RailError('provider_disabled', 'Honeycoin is not enabled for this deployment', 503);
  }
}

function toQuoteView(quote: RailQuote): RailQuoteView {
  return {
    id: quote.id,
    provider: quote.provider,
    direction: quote.direction,
    corridor: quote.corridor,
    fiat_amount: formatMoney(quote.fiat),
    fiat_currency: quote.fiat.asset,
    fiat_decimals: quote.fiat.decimals,
    crypto_amount: formatMoney(quote.crypto),
    asset: quote.asset,
    crypto_decimals: quote.crypto.decimals,
    chain: quote.chain,
    rate_numerator: quote.rate.numerator.toString(),
    rate_denominator: quote.rate.denominator.toString(),
    expires_at: quote.expiresAt.toISOString(),
    status: quote.status,
  };
}

function toOrderView(order: RailOrder): RailOrderView {
  return {
    id: order.id,
    quote_id: order.railQuoteId,
    provider: order.provider,
    direction: order.direction,
    corridor: order.corridor,
    fiat_amount: formatMoney(order.fiat),
    fiat_currency: order.fiat.asset,
    fiat_decimals: order.fiat.decimals,
    crypto_amount: formatMoney(order.crypto),
    asset: order.asset,
    crypto_decimals: order.crypto.decimals,
    chain: order.chain,
    status: order.status,
    provider_status: order.providerStatus,
    provider_ref: order.providerRef,
    external_reference: order.externalReference,
    instruction: order.instructions,
    refund_tx_hash: order.refundTxHash,
    failure_reason: order.failureReason,
    expires_at: order.instructionsExpireAt?.toISOString() ?? null,
    created_at: order.createdAt.toISOString(),
    confirmed_at: order.confirmedAt?.toISOString() ?? null,
  };
}

function toProviderQuote(quote: RailQuote): ProviderQuote {
  const snapshot = quote.providerSnapshot;
  const token = typeof snapshot.provider_token === 'string' ? snapshot.provider_token : null;
  return {
    ref: { provider: PROVIDER, id: quote.providerQuoteRef ?? quote.id },
    direction: quote.direction,
    fiatAmount: quote.fiat,
    cryptoAmount: quote.crypto,
    rate: quote.rate,
    fees: [],
    expiresAt: quote.expiresAt,
    providerToken: token,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: string }).code === '23505';
}

export class RailService {
  async quote(input: {
    userId: string;
    accountId: string;
    direction: MovementDirection;
    fiatCurrency: string;
    amount: string;
    method?: string;
    countryCode?: string;
    asset?: string;
  }): Promise<RailQuoteView> {
    assertHoneycoinReady();
    const capability =
      input.direction === MovementDirection.FiatToCrypto
        ? MovementCapability.CryptoIn
        : MovementCapability.CryptoOut;
    await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability,
    });

    const asset = (input.asset ?? 'USDC').toUpperCase();
    if (asset !== 'USDC') {
      throw new RailError(
        'unsupported_asset',
        'Honeycoin settlement on Base is USDC-only in this deployment',
        422,
      );
    }
    const token = requireToken(CHAIN_BASE, asset);
    const fiatCurrency = input.fiatCurrency.toUpperCase();
    const corridor = normaliseHoneycoinCountry(input.countryCode, fiatCurrency);
    const adapter = getHoneycoinAdapter();
    let quoted;
    try {
      quoted = await adapter.quote({
        direction: input.direction,
        fiatCurrency,
        crypto: { asset: token.symbol, decimals: token.decimals, chain: CHAIN_BASE },
        ...(input.direction === MovementDirection.FiatToCrypto
          ? { fiatAmount: moneyFromDecimalString(input.amount, 2, fiatCurrency) }
          : { cryptoAmount: moneyFromDecimalString(input.amount, token.decimals, token.symbol) }),
        countryCode: corridor,
        method: input.method,
      });
    } catch (error) {
      if (error instanceof AdapterError) {
        throw new RailError(error.code ?? 'provider_error', error.message, error.statusCode ?? 502);
      }
      throw error;
    }

    const stored = await railQuotesRepo.create({
      accountId: input.accountId,
      userId: input.userId,
      provider: PROVIDER,
      direction: input.direction,
      corridor,
      fiat: quoted.fiatAmount,
      crypto: quoted.cryptoAmount,
      rate: quoted.rate,
      feeTotal: zeroMoney(quoted.fiatAmount.decimals, quoted.fiatAmount.asset),
      asset: quoted.cryptoAmount.asset,
      chain: CHAIN_BASE,
      providerQuoteRef: quoted.ref.id,
      providerSnapshot: {
        provider_token: quoted.providerToken,
        method: input.method ?? 'momo',
        country: corridor,
      },
      expiresAt: quoted.expiresAt,
    });
    return toQuoteView(stored);
  }

  async createOrder(input: {
    userId: string;
    accountId: string;
    quoteId: string;
    idempotencyKey: string;
    chargeDetails?: HoneycoinChargeDetails;
    payoutMethod?: HoneycoinPayoutMethod;
  }): Promise<RailOrderView> {
    assertHoneycoinReady();
    const existing = await railOrdersRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
    if (existing) {
      if (existing.accountId !== input.accountId) {
        throw new RailError('idempotency_conflict', 'Idempotency key belongs to another account', 409);
      }
      if (!existing.providerRef && existing.status === MovementStatus.Created) {
        return toOrderView(await this.reconcileCreated(existing));
      }
      return toOrderView(existing);
    }

    const quote = await railQuotesRepo.findById(input.quoteId);
    if (!quote || quote.accountId !== input.accountId) {
      throw new RailError('quote_not_found', 'Rail quote was not found', 404);
    }
    if (quote.userId !== input.userId) {
      throw new RailError('quote_not_found', 'Rail quote was not found', 404);
    }
    if (quote.expiresAt.getTime() <= Date.now() || quote.status === RailQuoteStatus.Expired) {
      if (quote.status === RailQuoteStatus.Active) {
        await railQuotesRepo.markExpired(quote.id);
      }
      throw new RailError('quote_expired', 'Rail quote has expired; request a new quote', 409);
    }

    const byQuote = await railOrdersRepo.findByQuoteId(quote.id);
    if (byQuote) {
      return toOrderView(byQuote);
    }

    const capability =
      quote.direction === MovementDirection.FiatToCrypto
        ? MovementCapability.CryptoIn
        : MovementCapability.CryptoOut;
    const { wallet } = await requirePrivyMoneyContext({
      userId: input.userId,
      accountId: input.accountId,
      capability,
    });

    const externalReference = `echo_${randomUUID()}`;
    let order: RailOrder;
    try {
      order = await railOrdersRepo.create({
        accountId: input.accountId,
        userId: input.userId,
        railQuoteId: quote.id,
        provider: PROVIDER,
        direction: quote.direction,
        corridor: quote.corridor,
        fiat: quote.fiat,
        crypto: quote.crypto,
        asset: quote.asset,
        chain: quote.chain,
        walletId: wallet.id,
        externalReference,
        idempotencyKey: input.idempotencyKey,
        status: MovementStatus.Created,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const replay = await railOrdersRepo.findByIdempotencyKey(PROVIDER, input.idempotencyKey);
        if (replay) {
          return toOrderView(replay);
        }
      }
      throw error;
    }

    await railOrdersRepo.appendEvent({
      railOrderId: order.id,
      fromStatus: null,
      toStatus: MovementStatus.Created,
      reason: 'created',
    });
    await railQuotesRepo.markAccepted(quote.id);

    const adapter = getHoneycoinAdapter();
    try {
      const movement = await adapter.createMovement({
        quote: toProviderQuote(quote),
        direction: quote.direction,
        subject: { provider: PROVIDER, id: input.userId },
        destinationAddress: wallet.address,
        refundAddress: wallet.address,
        externalReference: order.externalReference,
        idempotencyKey: input.idempotencyKey,
        chargeDetails: input.chargeDetails,
        payoutMethod: input.payoutMethod,
      });
      order = await applyRailOrderStatus(order, {
        target: MovementStatus.Pending,
        reason: 'provider_accepted',
        providerStatus: movement.providerStatus,
        providerRef: movement.ref.id,
        instructions: serializeInstruction(movement.instruction),
        instructionsExpireAt: movement.expiresAt,
      });
    } catch (error) {
      if (error instanceof HoneycoinApiError && error.statusCode === 0) {
        await this.reconcileCreated(order);
        order = (await railOrdersRepo.findById(order.id)) ?? order;
      } else if (error instanceof AdapterError || error instanceof AppError) {
        const message = error.message;
        const statusCode = error.statusCode ?? 502;
        if (statusCode >= 400 && statusCode < 500) {
          order = await applyRailOrderStatus(order, {
            target: MovementStatus.Failed,
            reason: 'provider_rejected',
            providerStatus: 'failed',
            failureReason: message,
          });
        }
        if (error instanceof AdapterError) {
          throw new RailError(error.code ?? 'provider_error', message, statusCode);
        }
        throw error;
      } else {
        throw error;
      }
    }

    await enqueueRailOrderPoll(order);
    await auditService.record({
      actorType: 'user',
      actorId: input.userId,
      action: 'rail.order_created',
      resourceType: 'rail_order',
      resourceId: order.id,
      changes: { provider: PROVIDER, direction: quote.direction, corridor: quote.corridor },
    });
    return toOrderView(order);
  }

  async getOrder(input: {
    userId: string;
    accountId: string;
    orderId: string;
    refresh?: boolean;
  }): Promise<RailOrderView> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const order = await railOrdersRepo.findById(input.orderId);
    if (!order || order.accountId !== input.accountId) {
      throw new RailError('order_not_found', 'Rail order was not found', 404);
    }
    if (input.refresh !== false) {
      return toOrderView(await this.refreshOrder(order.id));
    }
    return toOrderView(order);
  }

  async listOrders(input: {
    userId: string;
    accountId: string;
    direction?: MovementDirection;
  }): Promise<RailOrderView[]> {
    await accountService.requireAccess(input.userId, input.accountId, AccountAccessRole.Viewer);
    const orders = await railOrdersRepo.listByAccountId(input.accountId, input.direction);
    return orders.map(toOrderView);
  }

  async refreshOrder(orderId: string): Promise<RailOrder> {
    const order = await railOrdersRepo.findById(orderId);
    if (!order) {
      throw new RailError('order_not_found', 'Rail order was not found', 404);
    }
    const adapter = getHoneycoinAdapter();
    let movement: RampMovement | null = null;
    if (order.providerRef) {
      try {
        movement = await adapter.getMovement({ provider: PROVIDER, id: order.providerRef });
      } catch (error) {
        if (error instanceof HoneycoinApiError && error.retryable) {
          await enqueueRailOrderPoll(order);
          return order;
        }
        throw error;
      }
    } else {
      movement = await adapter.getMovementByExternalReference(order.externalReference);
    }
    if (!movement) {
      return order;
    }
    return this.applyFetchedMovement(order, movement);
  }

  async applyFetchedMovement(
    order: RailOrder,
    movement: RampMovement,
    webhookInboxId?: string,
  ): Promise<RailOrder> {
    const mapped = mapHoneycoinStatus(movement.providerStatus);
    if (
      order.status === mapped.status &&
      movement.refundTxHash &&
      movement.refundTxHash !== order.refundTxHash
    ) {
      return railOrdersRepo.update({
        id: order.id,
        status: order.status,
        refundTxHash: movement.refundTxHash,
        providerStatus: movement.providerStatus,
        failureReason: order.failureReason,
      });
    }
    return applyRailOrderStatus(order, {
      target: mapped.status,
      reason: mapped.reason,
      providerStatus: movement.providerStatus,
      providerRef: movement.ref.id,
      refundTxHash: movement.refundTxHash,
      txHash: movement.txHash,
      failureReason: movement.failureReason,
      webhookInboxId,
      settledAmount: movement.settledAmount,
      instructions: Object.keys(order.instructions).length === 0 && movement.instruction
        ? serializeInstruction(movement.instruction)
        : undefined,
      instructionsExpireAt: movement.expiresAt,
    });
  }

  async listBanks(userId: string, accountId: string, country: string) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    assertHoneycoinReady();
    return getHoneycoinAdapter().listBanks(country);
  }

  async listMomoOperators(userId: string, accountId: string, currency?: string) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    assertHoneycoinReady();
    return getHoneycoinAdapter().listMomoOperators(currency);
  }

  async listUptime(userId: string, accountId: string, currency?: string) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    assertHoneycoinReady();
    return getHoneycoinAdapter().listUptime(currency);
  }

  async resolveAccount(
    userId: string,
    accountId: string,
    input: {
      accountNumber: string;
      currency: string;
      method: string;
      bankCode?: string;
      momoOperator?: string;
    },
  ) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    assertHoneycoinReady();
    return getHoneycoinAdapter().resolveAccount(input);
  }

  async liveRate(userId: string, accountId: string, from: string, to: string, amount: string) {
    await accountService.requireAccess(userId, accountId, AccountAccessRole.Viewer);
    assertHoneycoinReady();
    const adapter = getHoneycoinAdapter();
    const sourceDecimals = from.toUpperCase() === 'USDC' ? 6 : 2;
    const quoted = await adapter.quote({
      direction: from.toUpperCase() === 'USDC' ? MovementDirection.CryptoToFiat : MovementDirection.FiatToCrypto,
      fiatCurrency: from.toUpperCase() === 'USDC' ? to : from,
      crypto: { asset: 'USDC', decimals: 6, chain: CHAIN_BASE },
      ...(from.toUpperCase() === 'USDC'
        ? { cryptoAmount: moneyFromDecimalString(amount, 6, 'USDC') }
        : { fiatAmount: moneyFromDecimalString(amount, sourceDecimals, from.toUpperCase()) }),
    });
    return {
      from: quoted.rate.from,
      to: quoted.rate.to,
      rate_numerator: quoted.rate.numerator.toString(),
      rate_denominator: quoted.rate.denominator.toString(),
      fiat_amount: formatMoney(quoted.fiatAmount),
      crypto_amount: formatMoney(quoted.cryptoAmount),
      expires_at: quoted.expiresAt.toISOString(),
    };
  }

  private async reconcileCreated(order: RailOrder): Promise<RailOrder> {
    const movement = await getHoneycoinAdapter().getMovementByExternalReference(order.externalReference);
    if (!movement) {
      await enqueueRailOrderPoll(order);
      return order;
    }
    return this.applyFetchedMovement(order, movement);
  }
}

export const railService = new RailService();
