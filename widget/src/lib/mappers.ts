import type { ClientSession, OrderResponse, QuoteResponse } from '../types.js';

export function activeQuoteToResponse(quote: NonNullable<ClientSession['active_quote']>): QuoteResponse {
  return {
    quote_id: quote.quote_id,
    provider_quote_id: '',
    routing_provider: '',
    desk_rate: quote.desk_rate,
    fiat_amount: quote.fiat_amount,
    crypto_amount: quote.crypto_amount,
    expires_at: quote.expires_at,
    status: quote.status,
  };
}

export function activeOrderToResponse(order: NonNullable<ClientSession['active_order']>): OrderResponse {
  return {
    order_id: order.order_id,
    provider_order_id: '',
    status: order.status,
    compliance_status: order.compliance_status,
    programme_deposit_address: order.programme_deposit_address,
    tx_hash: order.tx_hash,
  };
}
