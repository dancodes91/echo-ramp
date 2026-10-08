import { randomUUID } from 'node:crypto';

import { config } from '../config/index.js';
import { isStubMode, useLydiamLiveHttp } from '../lib/adapter-mode.js';
import { DEFAULT_STUB_PROGRAMME_DEPOSIT } from '../lib/xrpl-rlusd.js';
import {
  AdapterError,
  NOT_IMPLEMENTED,
  OrderResponse,
  OrderStatusResponse,
  OrderSubmission,
  QuoteRequest,
  QuoteResponse,
  RoutingAdapter,
} from './adapter.types.js';
import { getLydiamHttpClient } from './lydiam/lydiam-http.client.js';
import { mapLydiamComplianceStatus } from './lydiam/lydiam-pack.mapper.js';

const orderStore = new Map<
  string,
  OrderStatusResponse & { providerOrderId: string }
>();

/**
 * The stub store is in-memory and lost on dev-server restarts, while orders
 * persist in Postgres. Lazily re-seed unknown provider order IDs so a restart
 * mid-flow doesn't strand existing orders.
 */
function ensureStubOrder(providerOrderId: string): OrderStatusResponse & { providerOrderId: string } {
  let stored = orderStore.get(providerOrderId);
  if (!stored) {
    stored = {
      providerOrderId,
      status: 'submitted',
      complianceStatus: 'pending',
    };
    orderStore.set(providerOrderId, stored);
  }
  return stored;
}

/** In-process routing stub for tests and ADAPTER_MODE=stub. */
class LydiamRoutingStubAdapter implements RoutingAdapter {
  readonly provider = 'lydiam';

  async requestQuote(input: QuoteRequest): Promise<QuoteResponse> {
    const providerQuoteId = `lydiam-q-${randomUUID().slice(0, 8)}`;
    return {
      providerQuoteId,
      deskRate: '1.0000',
      cryptoAmount: input.fiatAmount,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    };
  }

  async submitOrder(_input: OrderSubmission): Promise<OrderResponse> {
    const providerOrderId = `lydiam-o-${randomUUID().slice(0, 8)}`;
    orderStore.set(providerOrderId, {
      providerOrderId,
      status: 'submitted',
      complianceStatus: 'pending',
    });

    return {
      providerOrderId,
      status: 'submitted',
      programmeDepositAddress:
        config.XRPL_STUB_PROGRAMME_DEPOSIT_ADDRESS?.trim() || DEFAULT_STUB_PROGRAMME_DEPOSIT,
      complianceStatus: 'pending',
    };
  }

  async getOrderStatus(providerOrderId: string): Promise<OrderStatusResponse> {
    return ensureStubOrder(providerOrderId);
  }

  async reportCryptoDeposit(providerOrderId: string, txHash: string): Promise<void> {
    const stored = ensureStubOrder(providerOrderId);
    orderStore.set(providerOrderId, {
      ...stored,
      cryptoReceived: true,
      txHash,
    });
  }
}

/** Live HTTP routing via Lydiam programme API. */
class LydiamRoutingLiveAdapter implements RoutingAdapter {
  readonly provider = 'lydiam';
  private readonly client = getLydiamHttpClient();

  async requestQuote(input: QuoteRequest): Promise<QuoteResponse> {
    const response = await this.client.requestQuote({
      pair: input.pair,
      direction: input.direction,
      fiat_amount: input.fiatAmount,
      corridor: input.corridor,
    });

    return {
      providerQuoteId: response.quote_id,
      deskRate: response.desk_rate,
      cryptoAmount: response.crypto_amount,
      expiresAt: new Date(response.expires_at),
    };
  }

  async submitOrder(input: OrderSubmission): Promise<OrderResponse> {
    const response = await this.client.submitOrder({
      quote_id: input.quoteId,
      session_id: input.sessionId,
      direction: input.direction,
      fiat_amount: input.fiatAmount,
      crypto_amount: input.cryptoAmount,
    });

    return {
      providerOrderId: response.order_id,
      status: response.status,
      programmeDepositAddress: response.programme_deposit_address,
      complianceStatus: mapLydiamComplianceStatus(response.compliance_status),
    };
  }

  async getOrderStatus(providerOrderId: string): Promise<OrderStatusResponse> {
    const response = await this.client.getOrderStatus(providerOrderId);
    return {
      status: response.status,
      complianceStatus: mapLydiamComplianceStatus(response.compliance_status),
      cryptoReceived: response.crypto_received,
      txHash: response.tx_hash,
    };
  }

  async reportCryptoDeposit(providerOrderId: string, txHash: string): Promise<void> {
    await this.client.reportCryptoDeposit(providerOrderId, { tx_hash: txHash });
  }
}

/** Refuses quotes and orders when Lydiam is not the live rail and this is not the stub demo. */
class LydiamRoutingUnavailableAdapter implements RoutingAdapter {
  readonly provider = 'lydiam';

  async requestQuote(_input: QuoteRequest): Promise<QuoteResponse> {
    throw unavailable();
  }

  async submitOrder(_input: OrderSubmission): Promise<OrderResponse> {
    throw unavailable();
  }

  async getOrderStatus(_providerOrderId: string): Promise<OrderStatusResponse> {
    throw unavailable();
  }

  async reportCryptoDeposit(_providerOrderId: string, _txHash: string): Promise<void> {
    throw unavailable();
  }
}

function unavailable(): AdapterError {
  return new AdapterError(
    'Lydiam quotes are not available until that rail is connected.',
    'lydiam',
    'provider_unavailable',
    503,
  );
}

function createLydiamRoutingDelegate(): RoutingAdapter {
  if (useLydiamLiveHttp()) {
    return new LydiamRoutingLiveAdapter();
  }
  if (isStubMode()) {
    return new LydiamRoutingStubAdapter();
  }
  return new LydiamRoutingUnavailableAdapter();
}

/** Primary v1.2 path — quote/order via Lydiam programme (mandatory compliance routing). */
export class LydiamRoutingAdapter implements RoutingAdapter {
  readonly provider = 'lydiam';
  private readonly delegate = createLydiamRoutingDelegate();

  async requestQuote(input: QuoteRequest): Promise<QuoteResponse> {
    return this.delegate.requestQuote(input);
  }

  async submitOrder(input: OrderSubmission): Promise<OrderResponse> {
    return this.delegate.submitOrder(input);
  }

  async getOrderStatus(providerOrderId: string): Promise<OrderStatusResponse> {
    return this.delegate.getOrderStatus(providerOrderId);
  }

  async reportCryptoDeposit(providerOrderId: string, txHash: string): Promise<void> {
    return this.delegate.reportCryptoDeposit(providerOrderId, txHash);
  }

  static setOrderCleared(providerOrderId: string): void {
    const stored = ensureStubOrder(providerOrderId);
    orderStore.set(providerOrderId, {
      ...stored,
      status: 'submitted',
      complianceStatus: 'cleared',
    });
  }

  static setCryptoReceived(providerOrderId: string, txHash: string): void {
    const stored = ensureStubOrder(providerOrderId);
    orderStore.set(providerOrderId, {
      ...stored,
      cryptoReceived: true,
      txHash,
    });
  }

  static setOrderFilled(providerOrderId: string, txHash: string): void {
    const stored = ensureStubOrder(providerOrderId);
    orderStore.set(providerOrderId, {
      ...stored,
      status: 'filled',
      complianceStatus: 'cleared',
      txHash,
    });
  }

  static clearTestStore(): void {
    orderStore.clear();
  }
}

class RippleOtcAdapter implements RoutingAdapter {
  readonly provider = 'ripple_otc';

  async requestQuote(_input: QuoteRequest): Promise<QuoteResponse> {
    throw new AdapterError(
      'Direct Ripple OTC routing bypasses Lydiam — not enabled in v1.2',
      this.provider,
      'bypass_blocked',
      403,
    );
  }

  async submitOrder(_input: OrderSubmission): Promise<OrderResponse> {
    throw new AdapterError(
      'Direct Ripple OTC routing bypasses Lydiam — not enabled in v1.2',
      this.provider,
      'bypass_blocked',
      403,
    );
  }

  async getOrderStatus(_providerOrderId: string): Promise<OrderStatusResponse> {
    throw new AdapterError(NOT_IMPLEMENTED, this.provider);
  }

  async reportCryptoDeposit(_providerOrderId: string, _txHash: string): Promise<void> {
    throw new AdapterError(NOT_IMPLEMENTED, this.provider);
  }
}

class OpenFxAdapter implements RoutingAdapter {
  readonly provider = 'openfx';

  async requestQuote(_input: QuoteRequest): Promise<QuoteResponse> {
    throw new AdapterError(
      'Direct OpenFX routing bypasses Lydiam — not enabled in v1.2',
      this.provider,
      'bypass_blocked',
      403,
    );
  }

  async submitOrder(_input: OrderSubmission): Promise<OrderResponse> {
    throw new AdapterError(
      'Direct OpenFX routing bypasses Lydiam — not enabled in v1.2',
      this.provider,
      'bypass_blocked',
      403,
    );
  }

  async getOrderStatus(_providerOrderId: string): Promise<OrderStatusResponse> {
    throw new AdapterError(NOT_IMPLEMENTED, this.provider);
  }

  async reportCryptoDeposit(_providerOrderId: string, _txHash: string): Promise<void> {
    throw new AdapterError(NOT_IMPLEMENTED, this.provider);
  }
}

function createRoutingAdapter(): RoutingAdapter {
  switch (config.ROUTING_PROVIDER) {
    case 'lydiam':
      return new LydiamRoutingAdapter();
    case 'ripple_otc':
      return new RippleOtcAdapter();
    case 'openfx':
      return new OpenFxAdapter();
    default:
      throw new AdapterError(`Unknown routing provider: ${config.ROUTING_PROVIDER}`, 'routing');
  }
}

export class RoutingAdapterFactory {
  private static instance: RoutingAdapter | null = null;

  static getAdapter(): RoutingAdapter {
    if (!this.instance) {
      this.instance = createRoutingAdapter();
    }
    return this.instance;
  }

  static reset(): void {
    this.instance = null;
  }
}

export { RoutingAdapterFactory as RoutingAdapterService };
