import { AppError } from '../errors/app.error.js';
import { getBankAggregatorAdapter } from '../adapters/index.js';
import { getRoutingAdapter } from '../adapters/index.js';
import { processCryptoDeposit, CryptoDepositError } from '../queue/processors/crypto-deposit.processor.js';
import { bankLinksRepo } from '../db/repositories/bank-links.repo.js';
import { ordersRepo } from '../db/repositories/orders.repo.js';
import { paymentAuthorisationsRepo } from '../db/repositories/payment-authorisations.repo.js';
import { quotesRepo } from '../db/repositories/quotes.repo.js';
import { sessionsRepo } from '../db/repositories/sessions.repo.js';
import { walletsRepo } from '../db/repositories/wallets.repo.js';
import { tryResolveRlusdNetworkConfig } from '../lib/xrpl-rlusd.js';
import { isEvmWalletChain } from '../lib/wallet-chain.js';
import { requireToken } from '../lib/tokens.js';
import { sessionStateMachine } from './session-state-machine.service.js';
import { webhookDispatcherService } from './webhook-dispatcher.service.js';
import { accountService } from './account.service.js';
import { businessStandingService } from './business-standing.service.js';
import { auditService } from './audit.service.js';
import { bankLinkService } from './bank-link.service.js';
import { ledgerService } from './ledger.service.js';
import {
  ComplianceCheckpointStatus,
  EchoOrder,
  OrderStatus,
  PaymentAuthorisationStatus,
  QuoteStatus,
  RoutingProvider,
  SessionDirection,
  SessionState,
  LedgerEventType,
} from '../types/index.js';

export interface SubmitOrderInput {
  sessionId: string;
  quoteId: string;
  integratorId: string;
}

export interface CreateOnRampOrderInput {
  sessionId: string;
  quoteId: string;
  integratorId: string;
  walletId?: string;
  bankLinkId?: string;
}

export interface XrplOrderPaymentInstructions {
  kind: 'xrpl';
  orderId: string;
  network: string;
  wsUrl: string;
  sourceAddress: string;
  destination: string;
  destinationTag: number | null;
  memo: string | null;
  amount: string;
  currency: string;
  issuer: string;
  asset: string;
  faucetEnabled: boolean;
}

export interface EvmOrderPaymentInstructions {
  kind: 'evm_erc20';
  orderId: string;
  /** Canonical CAIP-2 id. */
  chainId: string;
  token: string;
  sourceAddress: string;
  to: string;
  /** Human decimal string from the legacy order; token decimals are explicit. */
  amount: string;
  decimals: number;
  asset: string;
  memo: string | null;
}

export type OrderPaymentInstructions =
  | XrplOrderPaymentInstructions
  | EvmOrderPaymentInstructions;

export class OrderService {
  async createPendingOnRampOrder(input: CreateOnRampOrderInput): Promise<{
    order: EchoOrder;
    paymentAuthorisationId: string;
    linkToken: string;
    sessionUrl: string;
  }> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session) {
      throw new OrderError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);
    await businessStandingService.requireBusinessMovement(session.accountId);

    if (session.direction !== SessionDirection.OnRamp) {
      throw new OrderError('invalid_direction', 'Pending on-ramp orders require an on-ramp session', 422);
    }

    const quote = await quotesRepo.findById(input.quoteId);
    if (!quote || quote.sessionId !== input.sessionId) {
      throw new OrderError('quote_not_found', 'Quote not found', 404);
    }

    if (quote.direction !== 'on_ramp') {
      throw new OrderError('invalid_quote_direction', 'Quote direction must be on_ramp', 422);
    }

    if (quote.status !== QuoteStatus.Accepted) {
      throw new OrderError('quote_invalid', 'Quote must be accepted before creating an on-ramp order', 422);
    }

    const existing = await ordersRepo.findBySessionId(input.sessionId);
    if (existing) {
      throw new OrderError('order_exists', 'An order already exists for this session', 409);
    }

    const wallet = input.walletId
      ? await walletsRepo.findById(input.walletId)
      : await walletsRepo.findPrimaryByAccountId(session.accountId);

    if (!wallet || wallet.accountId !== session.accountId) {
      throw new OrderError('wallet_required', 'A destination wallet is required for on-ramp orders', 422);
    }

    const bankLink = input.bankLinkId
      ? await bankLinksRepo.findById(input.bankLinkId)
      : await bankLinkService.getPrimaryLinkedAccount(session.accountId);

    if (!bankLink || bankLink.accountId !== session.accountId || bankLink.status !== 'linked') {
      throw new OrderError('bank_link_required', 'A linked bank account is required for on-ramp funding', 422);
    }

    const order = await ordersRepo.create({
      sessionId: input.sessionId,
      quoteId: input.quoteId,
      providerOrderId: null,
      direction: 'on_ramp',
      fiatAmount: quote.fiatAmount,
      cryptoAmount: quote.cryptoAmount,
      userWalletId: wallet.id,
      routingProvider: null,
      complianceStatus: null,
      programmeDepositAddress: null,
      status: OrderStatus.PendingSubmission,
      txHash: null,
      filledAt: null,
      settledAt: null,
      failureReason: null,
    });

    const currency = session.amountCurrency ?? 'USD';
    const adapter = getBankAggregatorAdapter(bankLink.provider);
    const accessToken = bankLinkService.getDecryptedAccessToken(bankLink);
    const authSession = await adapter.createPaymentAuthorization({
      accessToken,
      amount: quote.fiatAmount,
      currency,
      reference: order.id,
    });

    const authorisation = await paymentAuthorisationsRepo.create({
      orderId: order.id,
      userId: session.userId,
      bankLinkId: bankLink.id,
      provider: bankLink.provider,
      paymentIntentId: authSession.paymentIntentId,
      amount: quote.fiatAmount,
      currency,
      status: PaymentAuthorisationStatus.Initiated,
    });

    await sessionStateMachine.transition(input.sessionId, SessionState.FundingPending, 'order_submitted', {
      subStatus: { funding_leg: 'fiat' },
      mergeSubStatus: true,
    });

    await auditService.record({
      actorType: 'user',
      actorId: session.userId,
      action: 'order.created_on_ramp',
      resourceType: 'order',
      resourceId: order.id,
      changes: {
        session_id: input.sessionId,
        quote_id: quote.id,
        payment_authorisation_id: authorisation.id,
        fiat_amount: order.fiatAmount,
        crypto_amount: order.cryptoAmount,
      },
    });

    await webhookDispatcherService.dispatch(input.integratorId, {
      eventType: 'quote_accepted',
      sessionId: input.sessionId,
      data: {
        order_id: order.id,
        quote_id: quote.id,
        payment_authorisation_id: authorisation.id,
      },
      timestamp: new Date(),
    });

    return {
      order,
      paymentAuthorisationId: authorisation.id,
      linkToken: authSession.linkToken ?? authSession.paymentIntentId,
      sessionUrl: authSession.sessionUrl,
    };
  }

  async submitOrder(input: SubmitOrderInput): Promise<EchoOrder> {
    const session = await sessionsRepo.findById(input.sessionId);
    if (!session) {
      throw new OrderError('session_not_found', 'Session not found', 404);
    }
    await accountService.requireActiveAccount(session.accountId);
    await businessStandingService.requireBusinessMovement(session.accountId);

    const quote = await quotesRepo.findById(input.quoteId);
    if (!quote || quote.sessionId !== input.sessionId) {
      throw new OrderError('quote_not_found', 'Quote not found', 404);
    }

    if (quote.direction === 'on_ramp') {
      throw new OrderError(
        'use_quote_accept',
        'On-ramp orders are created when the quote is accepted; use POST /client/quotes/{id}/accept',
        422,
      );
    }

    if (quote.status !== QuoteStatus.Accepted && quote.status !== QuoteStatus.Ready) {
      throw new OrderError('quote_invalid', 'Quote must be accepted before submitting order', 422);
    }

    if (
      session.state !== SessionState.QuoteReceived &&
      session.state !== SessionState.FundingPending
    ) {
      throw new OrderError(
        'invalid_session_state',
        `Cannot submit order while session is in state ${session.state}`,
        409,
      );
    }

    let userWalletId: string | null = null;
    const wallet = await walletsRepo.findPrimaryByAccountId(session.accountId);
    if (!wallet) {
      throw new OrderError('wallet_required', 'A registered wallet is required for off-ramp orders', 422);
    }
    userWalletId = wallet.id;

    const routing = getRoutingAdapter();
    const orderResponse = await routing.submitOrder({
      quoteId: quote.providerQuoteId ?? input.quoteId,
      sessionId: input.sessionId,
      direction: quote.direction,
      fiatAmount: quote.fiatAmount,
      cryptoAmount: quote.cryptoAmount,
    });

    const order = await ordersRepo.create({
      sessionId: input.sessionId,
      quoteId: input.quoteId,
      providerOrderId: orderResponse.providerOrderId,
      direction: quote.direction,
      fiatAmount: quote.fiatAmount,
      cryptoAmount: quote.cryptoAmount,
      userWalletId,
      routingProvider: RoutingProvider.Lydiam,
      complianceStatus:
        orderResponse.complianceStatus === 'pending'
          ? ComplianceCheckpointStatus.Pending
          : orderResponse.complianceStatus === 'cleared'
            ? ComplianceCheckpointStatus.Cleared
            : orderResponse.complianceStatus === 'rejected'
              ? ComplianceCheckpointStatus.Rejected
              : null,
      programmeDepositAddress: orderResponse.programmeDepositAddress ?? null,
      status: OrderStatus.CompliancePending,
      txHash: null,
      filledAt: null,
      settledAt: null,
      failureReason: null,
    });

    await sessionStateMachine.transition(input.sessionId, SessionState.FundingPending, 'order_submitted', {
      subStatus: { funding_leg: 'awaiting_clearance' },
      mergeSubStatus: true,
    });

    await auditService.record({
      actorType: 'user',
      actorId: session.userId,
      action: 'order.submitted',
      resourceType: 'order',
      resourceId: order.id,
      changes: {
        session_id: input.sessionId,
        quote_id: quote.id,
        direction: order.direction,
        fiat_amount: order.fiatAmount,
        crypto_amount: order.cryptoAmount,
        compliance_status: order.complianceStatus,
      },
    });

    await webhookDispatcherService.dispatch(input.integratorId, {
      eventType: 'compliance_pending',
      sessionId: input.sessionId,
      data: {
        order_id: order.id,
        compliance_status: order.complianceStatus,
        programme_deposit_address: order.programmeDepositAddress,
      },
      timestamp: new Date(),
    });

    if (order.providerOrderId && order.complianceStatus === ComplianceCheckpointStatus.Pending) {
      const { enqueueOrderStatusCheck } = await import('../queue/order-status.js');
      await enqueueOrderStatusCheck(order.providerOrderId);
    }

    return order;
  }

  async confirmStablecoinSend(
    orderId: string,
    txHash: string,
    sessionUserId: string,
  ): Promise<EchoOrder> {
    const order = await ordersRepo.findById(orderId);
    if (!order) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    const session = await sessionsRepo.findById(order.sessionId);
    if (!session || session.userId !== sessionUserId) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    if (session.direction !== SessionDirection.OffRamp) {
      throw new OrderError(
        'invalid_direction',
        'Stablecoin send confirmation is only available for off-ramp orders',
        422,
      );
    }

    if (!order.providerOrderId) {
      throw new OrderError('provider_order_missing', 'Order has no provider reference', 422);
    }

    try {
      await processCryptoDeposit({
        providerOrderId: order.providerOrderId,
        txHash,
        source: 'client',
      });
    } catch (err) {
      if (err instanceof CryptoDepositError) {
        throw new OrderError(err.code, err.message, err.statusCode, {
          retryable: err.retryable,
        });
      }
      throw err;
    }

    const updated = await ordersRepo.findById(orderId);
    if (!updated) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }
    return updated;
  }

  async getOrder(orderId: string): Promise<EchoOrder | null> {
    return ordersRepo.findById(orderId);
  }

  /**
   * Server-authoritative payment instructions for an off-ramp order.
   * The widget must build the XRPL Payment from this payload — never from
   * browser-editable destination fields.
   */
  async getPaymentInstructions(
    orderId: string,
    sessionUserId: string,
  ): Promise<OrderPaymentInstructions> {
    const order = await ordersRepo.findById(orderId);
    if (!order) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    const session = await sessionsRepo.findById(order.sessionId);
    if (!session || session.userId !== sessionUserId) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    if (session.direction !== SessionDirection.OffRamp) {
      throw new OrderError(
        'invalid_direction',
        'Payment instructions are only available for off-ramp orders',
        422,
      );
    }

    if (!order.programmeDepositAddress) {
      throw new OrderError(
        'deposit_address_missing',
        'Order has no programme deposit address yet',
        422,
      );
    }

    const wallet = order.userWalletId
      ? await walletsRepo.findById(order.userWalletId)
      : await walletsRepo.findPrimaryByAccountId(session.accountId);
    if (!wallet) {
      throw new OrderError('wallet_required', 'A registered wallet is required', 422);
    }

    if (isEvmWalletChain(wallet.chain)) {
      const chain = wallet.chain.toLowerCase();
      const token = requireToken(chain, session.sourceAsset);
      return {
        kind: 'evm_erc20',
        orderId: order.id,
        chainId: chain,
        token: token.address,
        sourceAddress: wallet.address,
        to: order.programmeDepositAddress,
        amount: order.cryptoAmount,
        decimals: token.decimals,
        asset: token.symbol,
        memo: null,
      };
    }

    const resolved = tryResolveRlusdNetworkConfig();
    if (!resolved.ok) {
      throw new OrderError('xrpl_config_invalid', resolved.error, 422);
    }
    const xrpl = resolved.config;

    // Destination tag / memo stay null until BCB/Lydiam confirm they are required.
    // When present on the order/session metadata they are forwarded unchanged.
    const meta = session.metadata ?? {};
    const destinationTag =
      typeof meta.destination_tag === 'number'
        ? meta.destination_tag
        : typeof meta.destinationTag === 'number'
          ? meta.destinationTag
          : null;
    const memo =
      typeof meta.memo === 'string'
        ? meta.memo
        : typeof meta.payment_memo === 'string'
          ? meta.payment_memo
          : null;

    return {
      kind: 'xrpl',
      orderId: order.id,
      network: xrpl.network,
      wsUrl: xrpl.wsUrl,
      sourceAddress: wallet.address,
      destination: order.programmeDepositAddress,
      destinationTag,
      memo,
      amount: order.cryptoAmount,
      currency: xrpl.currency,
      issuer: xrpl.issuer,
      asset: session.sourceAsset,
      faucetEnabled: xrpl.faucetEnabled,
    };
  }

  async initiateBankPayout(
    orderId: string,
    bankLinkId: string | undefined,
    sessionUserId: string,
  ): Promise<{
    paymentAuthorisationId: string;
    provider: string;
    linkToken: string;
    sessionUrl: string;
    amount: string;
    currency: string;
    status: string;
  }> {
    const order = await ordersRepo.findById(orderId);
    if (!order) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    const session = await sessionsRepo.findById(order.sessionId);
    if (!session || session.userId !== sessionUserId) {
      throw new OrderError('order_not_found', 'Order not found', 404);
    }

    if (session.direction !== SessionDirection.OffRamp) {
      throw new OrderError('invalid_direction', 'Bank payout is only available for off-ramp orders', 422);
    }

    if (session.state !== SessionState.Settling && session.state !== SessionState.FundingPending) {
      throw new OrderError(
        'invalid_session_state',
        `Bank payout requires session in settling state, got ${session.state}`,
        409,
      );
    }

    if (order.status !== OrderStatus.Filled && order.status !== OrderStatus.Settled) {
      throw new OrderError(
        'order_not_filled',
        'Bank payout can only be initiated after the order is filled',
        422,
      );
    }

    const bankLink = bankLinkId
      ? await bankLinksRepo.findById(bankLinkId)
      : await bankLinkService.getPrimaryLinkedAccount(session.accountId);

    if (!bankLink || bankLink.accountId !== session.accountId || bankLink.status !== 'linked') {
      throw new OrderError('bank_link_required', 'A linked bank account is required for payout', 422);
    }

    const adapter = getBankAggregatorAdapter(bankLink.provider);
    const accessToken = bankLinkService.getDecryptedAccessToken(bankLink);
    const currency = session.amountCurrency ?? 'USD';

    const authSession = await adapter.createPaymentAuthorization({
      accessToken,
      amount: order.fiatAmount,
      currency,
      reference: order.id,
    });

    const authorisation = await paymentAuthorisationsRepo.create({
      orderId: order.id,
      userId: session.userId,
      bankLinkId: bankLink.id,
      provider: bankLink.provider,
      paymentIntentId: authSession.paymentIntentId,
      amount: order.fiatAmount,
      currency,
      status: PaymentAuthorisationStatus.Initiated,
    });

    await ledgerService.appendEvent({
      sessionId: session.id,
      eventType: LedgerEventType.FiatWithdrawal,
      asset: currency,
      amount: order.fiatAmount,
      counterparty: bankLink.provider,
      referenceId: authorisation.id,
      orderId: order.id,
      metadata: {
        executed_by: 'user',
        provider: bankLink.provider,
        payment_intent_id: authSession.paymentIntentId,
      },
    });

    return {
      paymentAuthorisationId: authorisation.id,
      provider: bankLink.provider,
      linkToken: authSession.linkToken ?? authSession.paymentIntentId,
      sessionUrl: authSession.sessionUrl,
      amount: order.fiatAmount,
      currency,
      status: PaymentAuthorisationStatus.Initiated,
    };
  }

  async updateStatus(orderId: string, status: OrderStatus): Promise<EchoOrder> {
    return ordersRepo.updateStatus(orderId, status);
  }
}

export class OrderError extends AppError {
  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(code, message, statusCode, undefined, details);
    this.name = 'OrderError';
  }
}

export const orderService = new OrderService();
