export type WidgetEnvironment = 'sandbox' | 'production';
export type WidgetAuthMode = 'session' | 'privy';
export type WidgetDirection = 'on_ramp' | 'off_ramp' | 'wallet_to_wallet';

export interface WidgetTheme {
  primaryColor?: string;
  fontFamily?: string;
  borderRadius?: string;
}

export type WidgetEventType =
  | 'ready'
  | 'step_changed'
  | 'kyc_started'
  | 'rail_selected'
  | 'quote_ready'
  | 'order_submitted'
  | 'completed'
  | 'failed'
  | 'resize'
  | 'error'
  | 'session_expired'
  | 'destroyed';

export interface WidgetEvent {
  type: WidgetEventType;
  sessionId?: string;
  step?: string;
  state?: string;
  height?: number;
  message?: string;
  detail?: Record<string, unknown>;
}

export const SDK_MESSAGE_PREFIX = 'echo-ramp:' as const;

export interface InitMessage {
  type: `${typeof SDK_MESSAGE_PREFIX}init`;
  authMode?: WidgetAuthMode;
  clientToken?: string;
  apiBaseUrl: string;
  environment: WidgetEnvironment;
  parentOrigin: string;
  theme?: WidgetTheme;
  locale?: string;
  direction?: WidgetDirection;
  amount?: string;
  currency?: string;
  settlement?: {
    onRampMode?: 'straight_through' | 'privy_then_forward';
    destinationAddress: string;
    destinationMemo?: string | null;
  };
}

export interface ClientSession {
  session_id: string;
  client_token: string;
  state: string;
  status?: string;
  sub_status?: Record<string, unknown>;
  required_actions: string[];
  direction: WidgetDirection;
  source_asset: string;
  target_asset: string;
  amount: string | null;
  currency: string | null;
  corridor: string;
  metadata: Record<string, unknown>;
  expires_at: string;
  updated_at: string;
  created_at: string;
  account_id?: string;
  account?: {
    id: string;
    type: string;
    display_name: string;
  } | null;
  settlement?: {
    on_ramp_mode: 'straight_through' | 'privy_then_forward' | null;
    destination_address: string | null;
    destination_memo: string | null;
    locked: boolean;
    chain: string;
    source: 'session' | 'account' | 'none';
  };
  kyc: { level: string | null; status: string | null };
  named_account: {
    id: string;
    account_identifier: string;
    currency: string;
    provider: string;
    status: string;
  } | null;
  wallets: Array<{
    id: string;
    address: string;
    chain: string;
    asset: string;
    status: string;
  }>;
  active_quote?: {
    quote_id: string;
    status: string;
    expires_at: string;
    fiat_amount: string;
    crypto_amount: string;
    desk_rate: string;
  } | null;
  active_order?: {
    order_id: string;
    status: string;
    compliance_status: string | null;
    programme_deposit_address: string | null;
    tx_hash: string | null;
  } | null;
}

export interface ApiProblem {
  type: string;
  title: string;
  status: number;
  detail: string;
  error_code: string;
  details?: Record<string, unknown>;
}

export interface QuoteResponse {
  quote_id: string;
  provider_quote_id: string;
  routing_provider: string;
  desk_rate: string;
  fiat_amount: string;
  crypto_amount: string;
  expires_at: string;
  status: string;
}

export interface OrderResponse {
  order_id: string;
  provider_order_id: string;
  status: string;
  compliance_status: string | null;
  programme_deposit_address: string | null;
  tx_hash?: string | null;
}

export interface TransferResponse {
  transfer_id: string;
  session_id: string;
  source_wallet_id: string;
  destination_wallet_id: string;
  asset: string;
  amount: string;
  tx_hash: string | null;
  status: string;
}

export interface AccountSummary {
  account_id: string;
  type: 'personal' | 'business' | string;
  display_name: string;
  role: 'owner' | 'admin' | 'viewer' | string;
  status: string;
  active?: boolean;
}

export type WidgetStep =
  | 'loading'
  | 'kyc'
  | 'compliance_wait'
  | 'bank_link'
  | 'wallet'
  | 'quote'
  | 'order_off_ramp'
  | 'order_on_ramp'
  | 'transfer'
  | 'completed'
  | 'failed'
  | 'error'
  | 'privy_login'
  | 'rail_picker'
  | 'rail_pay';

export type RailsStep = 'wallet' | 'rail' | 'pay' | 'done';
