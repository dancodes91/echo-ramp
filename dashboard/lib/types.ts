export type SessionDirection = 'off_ramp' | 'on_ramp' | 'wallet_to_wallet';

export type SimAction =
  | 'kyc-approved'
  | 'pack-approved'
  | 'compliance-cleared'
  | 'fiat-deposit'
  | 'payout-completed'
  | 'funding-completed'
  | 'crypto-sent'
  | 'xrpl-broadcast';

export interface CreateSessionResponse {
  session_id: string;
  client_token: string;
  user_id?: string;
  [key: string]: unknown;
}

export interface DebugSession {
  id: string;
  user_id: string;
  integrator_id: string;
  direction: SessionDirection;
  state: string;
  sub_status?: Record<string, unknown>;
  required_actions: string[];
  source_asset: string;
  target_asset: string;
  amount: string | null;
  currency: string | null;
  corridor: string | null;
  metadata: unknown;
  created_at: string;
  updated_at: string;
}

export interface DebugOrder {
  order_id: string;
  status: string;
  provider_order_id: string | null;
  compliance_status: string | null;
  programme_deposit_address: string | null;
  tx_hash: string | null;
  fiat_amount: string | null;
  crypto_amount: string | null;
}

export interface DebugPaymentAuth {
  id: string;
  payment_intent_id: string | null;
  status: string;
  amount: string | null;
  currency: string | null;
  provider: string | null;
}

export interface DebugTransfer {
  id: string;
  status: string;
  amount: string;
  asset: string;
  tx_hash: string | null;
}

export interface DebugLedgerEvent {
  id: string;
  event_type: string;
  asset: string;
  amount: string;
  direction?: string | null;
  counterparty: string | null;
  reference_id: string | null;
  order_id?: string | null;
  transfer_id?: string | null;
  tx_hash?: string | null;
  status?: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface DebugWebhook {
  id: string;
  source: string;
  external_event_id: string | null;
  signature_verified: boolean;
  processed_at: string | null;
  created_at: string;
  payload: unknown;
}

export interface DebugSnapshot {
  session: DebugSession;
  kyc: { status: string; level?: string | null; sumsub_applicant_id?: string | null } | null;
  compliance_submission: {
    id: string;
    partner: string;
    external_ref: string | null;
    status: string;
  } | null;
  named_account: {
    id: string;
    account_identifier: string;
    currency: string;
    status: string;
    bcb_correlation_id: string | null;
  } | null;
  wallets: Array<{ id: string; address: string; chain: string; asset: string }>;
  bank_links: Array<{
    id: string;
    provider: string;
    status: string;
    masked_account_number: string | null;
  }>;
  active_quote: {
    quote_id: string;
    status: string;
    desk_rate: string;
    fiat_amount: string;
    crypto_amount: string;
    expires_at: string;
  } | null;
  order: DebugOrder | null;
  payment_authorisation: DebugPaymentAuth | null;
  transfer: DebugTransfer | null;
  ledger_events: DebugLedgerEvent[];
  inbound_webhooks: DebugWebhook[];
  audit_logs?: DebugAuditLog[];
  outbound_webhooks?: DebugOutboundWebhook[];
}

export interface DebugAuditLog {
  id: string;
  actor_type: string;
  actor_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  changes: unknown;
  created_at: string;
}

export interface DebugOutboundWebhook {
  id: string;
  event_type: string;
  status: string;
  attempts: number;
  response_code: number | null;
  last_error: string | null;
  idempotency_key: string;
  created_at: string;
  last_attempt_at: string | null;
}

export interface SimulateResponse {
  action: string;
  session_id: string;
  payload: unknown;
  result?: { tx_hash?: string; [key: string]: unknown };
}

export interface SdkEventEntry {
  at: string;
  source: 'sdk';
  title: string;
  detail: Record<string, unknown>;
}

export interface MountHandle {
  destroy: () => void;
}

export interface MountOptions {
  clientToken?: string;
  authMode?: 'session' | 'privy';
  environment: 'sandbox' | 'production';
  apiBaseUrl?: string;
  widgetBaseUrl?: string;
  direction?: 'on_ramp' | 'off_ramp' | 'wallet_to_wallet';
  amount?: string;
  currency?: string;
  onEvent?: (event: { type: string; [key: string]: unknown }) => void;
}

declare global {
  interface Window {
    EchoRamp?: {
      mount: (container: string | HTMLElement, options: MountOptions) => MountHandle;
    };
  }
}

export {};
