export interface SettlementDestination {
  on_ramp_mode: 'straight_through' | 'privy_then_forward' | null;
  destination_address: string | null;
  destination_memo: string | null;
  locked: boolean;
  chain: string;
  source: 'session' | 'account' | 'none';
}

export interface RailQuote {
  id: string;
  provider: string;
  direction: string;
  corridor: string;
  fiat_amount: string;
  fiat_currency: string;
  fiat_decimals: number;
  crypto_amount: string;
  asset: string;
  crypto_decimals: number;
  chain: string;
  rate_numerator: string;
  rate_denominator: string;
  expires_at: string;
  status: string;
  permit?: {
    token_address: string;
    spender: string | null;
    amount: string;
    deadline: number;
    typed_data: Record<string, unknown> | null;
  } | null;
}

export interface RailOption {
  provider: string;
  display_name: string;
  region: string;
  capability: string;
  selectable: boolean;
  blocker: string | null;
  fee_band: string;
  settlement_hint: string;
  href: string;
  default_fiat: string | null;
  connection_status: string;
  verification_status: string;
  quote: RailQuote | null;
  quote_error: string | null;
}

export interface RailOrder {
  id: string;
  quote_id: string | null;
  provider: string;
  direction: string;
  corridor: string;
  fiat_amount: string;
  fiat_currency: string;
  crypto_amount: string;
  asset: string;
  chain: string;
  status: string;
  provider_status: string | null;
  provider_ref: string | null;
  external_reference: string;
  instruction: Record<string, unknown>;
  refund_tx_hash: string | null;
  failure_reason: string | null;
  expires_at: string | null;
  created_at: string;
  confirmed_at: string | null;
  settlement_mode?: string | null;
  settlement_address?: string | null;
}

export interface CorridorKyc {
  subject_type: string;
  status: string;
  provider_status: string;
  hosted_url: string | null;
  sub_account_id?: string | null;
  email?: string | null;
  capabilities: string[];
  outstanding_requirements: string[];
  rejection_reason: string | null;
  retryable: boolean;
}

export interface DepositAccount {
  id: string;
  currency: string;
  rail: string;
  status: string;
  reusable: boolean;
  instruction: {
    kind: string;
    reusable: boolean;
    account_name: string | null;
    account_number: string | null;
    bank_name: string | null;
    routing_number: string | null;
    iban: string | null;
    bic: string | null;
    reference: string | null;
    expires_at: string | null;
  } | null;
}

export interface PayoutAccount {
  id: string;
  currency: string;
  rail: string;
  country: string | null;
  holder_name: string | null;
  masked_identifier: string;
  status: string;
  verification_status: string;
}

export interface WalletAction {
  id: string;
  kind: string;
  status: string;
  amount: string | null;
  asset: string | null;
  tx_hash: string | null;
  failure_reason: string | null;
}

export interface CardOnramp {
  destination: { chain: string; asset: string; address: string };
  source: { assets: string[] };
  environment: 'sandbox' | 'production';
}

export interface PlatformAuthResponse {
  token: string;
  user: { id: string };
  active_account_id: string;
  accounts: Array<{
    id: string;
    type: string;
    display_name: string;
    status: string;
    role: string;
  }>;
}

export interface AccountVerification {
  subject_type: string;
  status: string;
  provider_status: string;
  hosted_url: string | null;
  tos_accepted: boolean;
  tos_url: string | null;
  capabilities: string[];
  outstanding_requirements: string[];
  rejection_reason: string | null;
  retryable: boolean;
}
