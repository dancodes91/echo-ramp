import { API_BASE } from './config';

export interface PlatformAccount {
  account_id: string;
  type: string;
  display_name: string;
  role: string;
  status: string;
  active?: boolean;
}

export interface PlatformCapabilityDecision {
  allowed: boolean;
  denial_codes: string[];
}

export interface PlatformAccountCapabilities {
  account_id: string;
  policy: string;
  capabilities: Record<string, PlatformCapabilityDecision>;
  eligibility: {
    personal_verification: string;
    kyb_pack_submitted: boolean;
    sanctions: string;
    personal_identity_capture: { status: string };
    echo_kyb_pack: { status: string };
    wallet: PlatformCapabilityDecision;
    privy_business_quorum: {
      status: string;
      available_members: number;
      required_members: number;
      authorization_threshold: number;
      denial_codes: string[];
    };
  };
  providers: PlatformProviderCapabilitySummary[];
}

export interface PlatformProviderCapabilitySummary {
  provider: string;
  display_name: string;
  status: string;
  verification_status: string;
  capabilities: Array<{
    capability: string;
    status: string;
    verification_status: string;
  }>;
  actions: {
    connect: PlatformCapabilityDecision;
    fiat_in: PlatformCapabilityDecision | null;
    fiat_out: PlatformCapabilityDecision | null;
  };
}

export interface PlatformWallet {
  id: string;
  address: string;
  chain: string;
  asset: string;
  status: string;
  provider?: string | null;
  external_wallet_id?: string | null;
}

export interface PlatformBankLink {
  id: string;
  provider: string;
  masked_account_number: string | null;
  institution_name: string | null;
  status: string;
}

export interface PlatformTransfer {
  transfer_id: string;
  session_id: string;
  source_wallet_id: string;
  destination_wallet_id: string;
  asset: string;
  amount: string;
  tx_hash: string | null;
  status: string;
}

export interface PlatformNamedAccount {
  id: string;
  account_identifier: string;
  currency: string;
  provider: string;
  status: string;
  available_balance: string | null;
  pending_balance: string | null;
  payment_reference: string | null;
}

export interface PlatformKyc {
  level: string | null;
  status: string | null;
}

export interface PlatformSession {
  session_id: string;
  account_id: string;
  direction: string;
  account: { id: string; type: string; display_name: string } | null;
  kyc: PlatformKyc;
  named_account: PlatformNamedAccount | null;
  wallets: PlatformWallet[];
}

export interface PlatformActivityItem {
  id: string;
  kind: 'transfer' | 'order' | 'bank_link' | 'wallet' | 'rail_order' | 'wallet_action' | 'business_payment';
  title: string;
  amount: string | null;
  asset: string | null;
  direction: 'in' | 'out' | 'neutral';
  status: string;
  created_at: string;
  reference?: string | null;
  counterparty_label?: string | null;
  explorer_url?: string | null;
}

export interface PaymentInstructions {
  transfer_id: string;
  network: string;
  ws_url: string;
  source_address: string;
  destination: string;
  destination_tag: number | null;
  memo: string | null;
  amount: string;
  currency: string;
  issuer: string;
  asset: string;
  faucet_enabled: boolean;
}

export interface KycInitiateResult {
  kyc_provider: string;
  external_token: string | null;
  applicant_id: string | null;
  redirect_url: string | null;
  level: string;
}

const UUID_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function idempotencyKeyFromBody(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { idempotency_key?: unknown };
    if (typeof parsed.idempotency_key === 'string' && UUID_KEY.test(parsed.idempotency_key)) {
      return parsed.idempotency_key;
    }
  } catch {
    return null;
  }
  return null;
}

export interface KycStatusResult {
  status: string;
  level: string;
  sumsub_applicant_id: string | null;
}

async function clientApi<T>(token: string, path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body) {
    headers['content-type'] = 'application/json';
    const provided = headers['Idempotency-Key'] ?? headers['idempotency-key'];
    if (!provided && typeof options.body === 'string') {
      headers['Idempotency-Key'] = idempotencyKeyFromBody(options.body) ?? crypto.randomUUID();
    } else if (!provided) {
      headers['Idempotency-Key'] = crypto.randomUUID();
    }
  }
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await response.text();
  let body: Record<string, unknown> | null = null;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    body = { raw: text };
  }
  if (!response.ok) {
    const detail =
      (typeof body?.detail === 'string' && body.detail) ||
      (typeof body?.message === 'string' && body.message) ||
      `Request failed (${response.status})`;
    throw new PlatformApiError(detail, response.status, typeof body?.error_code === 'string' ? body.error_code : null);
  }
  return body as T;
}

export class PlatformApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message);
    this.name = 'PlatformApiError';
  }
}

export function listPlatformAccounts(token: string) {
  return clientApi<{ accounts: PlatformAccount[] }>(token, '/v1/client/accounts');
}

export function getPlatformAccountCapabilities(token: string, accountId: string) {
  return clientApi<PlatformAccountCapabilities>(
    token,
    `/v1/client/accounts/${accountId}/capabilities`,
  );
}

export function getPlatformSession(token: string) {
  return clientApi<PlatformSession>(token, '/v1/client/session');
}

export interface PlatformAuthSession {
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

export async function switchPlatformAuthAccount(
  token: string,
  accountId: string,
): Promise<PlatformAuthSession> {
  const response = await fetch(`${API_BASE}/v1/auth/accounts/${accountId}/sessions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ account_id: accountId }),
  });
  const body = (await response.json().catch(() => ({}))) as PlatformAuthSession & {
    detail?: string;
    message?: string;
  };
  if (!response.ok || !body.token) {
    throw new Error(body.detail ?? body.message ?? `Account switch failed (${response.status})`);
  }
  return body;
}

export interface PlatformTokenBalance {
  wallet_id: string;
  wallet_address: string;
  chain: string;
  token: string;
  asset: string;
  amount: string;
  decimals: number;
  observed_at: string;
}

export function listPlatformBalances(token: string, accountId: string) {
  return clientApi<{ balances: PlatformTokenBalance[] }>(
    token,
    `/v1/client/accounts/${accountId}/balances`,
  );
}

export function switchPlatformAccount(token: string, accountId: string) {
  return clientApi<PlatformSession>(token, '/v1/client/session/account', {
    method: 'POST',
    body: JSON.stringify({ account_id: accountId }),
  });
}

export function listPlatformWallets(token: string, accountId: string) {
  return clientApi<{ wallets: PlatformWallet[] }>(token, `/v1/client/accounts/${accountId}/wallets`);
}

export interface PlatformSettlementDestination {
  on_ramp_mode: 'straight_through' | 'privy_then_forward' | null;
  destination_address: string | null;
  destination_memo: string | null;
  locked: boolean;
  chain: string;
  source: 'session' | 'account' | 'none';
}

export function getPlatformSettlement(token: string, accountId: string) {
  return clientApi<PlatformSettlementDestination>(
    token,
    `/v1/client/accounts/${accountId}/settlement-destination`,
  );
}

export interface PlatformKybPack {
  account_id: string;
  status: 'draft' | 'submitted';
  pack: Record<string, unknown>;
  submitted_at: string | null;
  updated_at: string;
}

export function getPlatformKybPack(token: string, accountId: string) {
  return clientApi<PlatformKybPack>(token, `/v1/client/accounts/${accountId}/kyb-pack`);
}

export function savePlatformKybPack(
  token: string,
  accountId: string,
  input: { pack: Record<string, unknown>; submit?: boolean },
) {
  return clientApi<PlatformKybPack>(token, `/v1/client/accounts/${accountId}/kyb-pack`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function listPlatformBankLinks(token: string, accountId: string) {
  return clientApi<{ bank_links: PlatformBankLink[] }>(
    token,
    `/v1/client/accounts/${accountId}/bank-links`,
  );
}

export function registerPlatformWallet(token: string, address: string) {
  return clientApi<PlatformWallet>(token, '/v1/client/wallets', {
    method: 'POST',
    body: JSON.stringify({ address, chain: 'XRPL' }),
  });
}

export interface PlatformDepositAccount {
  id: string;
  currency: string;
  rail: string;
  status: string;
  reusable: boolean;
  destination: { asset: string; chain: string };
  display: Record<string, unknown>;
  instruction: {
    kind: 'bank_transfer';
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

export interface PlatformPayoutAccount {
  id: string;
  currency: string;
  rail: string;
  country: string | null;
  holder_name: string | null;
  masked_identifier: string;
  status: string;
  verification_status: string;
}

export interface PlatformWalletAction {
  id: string;
  kind: string;
  status: string;
  provider_status: string | null;
  amount: string | null;
  asset: string | null;
  decimals: number | null;
  target_amount?: string | null;
  target_asset?: string | null;
  target_decimals?: number | null;
  target_chain?: string | null;
  chain?: string | null;
  tx_hash: string | null;
  failure_reason: string | null;
  retryable: boolean;
  expires_at?: string | null;
  created_at: string;
  confirmed_at: string | null;
}

export interface PlatformEarnVault {
  id: string;
  protocol: string;
  name: string;
  asset: string;
  decimals: number;
  chain: string;
  apy_bps: number | null;
  apy_observed_at: string;
  minimum_deposit: string | null;
  available_liquidity_usd: string | null;
}

export interface PlatformEarnPosition {
  id: string;
  vault_id: string;
  vault_name: string | null;
  protocol: string;
  chain: string;
  asset: string;
  decimals: number;
  principal: string;
  balance: string;
  yield_amount: string;
  apy_bps: number | null;
  apy_observed_at: string | null;
  status: string;
  last_synced_at: string | null;
}

export interface PlatformCardOnramp {
  destination: { chain: string; asset: string; address: string };
  source: { assets: string[] };
  environment: 'sandbox' | 'production';
}

export function synchronizePlatformPrivyWallet(token: string, accountId: string, chain?: string) {
  return clientApi<PlatformWallet>(token, `/v1/client/accounts/${accountId}/wallets/privy`, {
    method: 'POST',
    body: JSON.stringify(chain ? { chain } : {}),
  });
}

export function ensurePlatformDepositAccount(
  token: string,
  accountId: string,
  currency?: string,
) {
  return clientApi<PlatformDepositAccount>(
    token,
    `/v1/client/accounts/${accountId}/fiat/deposit-accounts`,
    {
      method: 'POST',
      body: JSON.stringify(currency ? { currency } : {}),
    },
  );
}

export function getPlatformCardOnramp(token: string, accountId: string) {
  return clientApi<PlatformCardOnramp>(token, `/v1/client/accounts/${accountId}/fiat/card-onramp`);
}

export function listPlatformPayoutAccounts(token: string, accountId: string) {
  return clientApi<{ payout_accounts: PlatformPayoutAccount[] }>(
    token,
    `/v1/client/accounts/${accountId}/fiat/payout-accounts`,
  );
}

export function registerPlatformPayoutAccount(
  token: string,
  accountId: string,
  input: {
    rail: 'us_ach' | 'us_wire' | 'sepa' | 'gbp_faster_payments' | 'swift' | 'pix';
    currency: string;
    country: string;
    account_holder_name: string;
    bank_name?: string;
    details: Record<string, string>;
    address?: Record<string, string>;
  },
) {
  return clientApi<PlatformPayoutAccount>(
    token,
    `/v1/client/accounts/${accountId}/fiat/payout-accounts`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function createPlatformPayout(
  token: string,
  accountId: string,
  input: {
    payout_account_id: string;
    amount: string;
    user_token: string;
    idempotency_key: string;
    asset?: string;
  },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/fiat/payouts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function registerPlatformAccountWallet(
  token: string,
  accountId: string,
  input: {
    address: string;
    chain: string;
    asset?: string;
    provider?: 'privy' | 'palisade';
    external_wallet_id?: string;
  },
) {
  return clientApi<PlatformWallet>(token, `/v1/client/accounts/${accountId}/wallets`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function recordPlatformEvmTransfer(
  token: string,
  accountId: string,
  input: {
    wallet_id: string;
    tx_hash: string;
    to_address: string;
    amount: string;
    chain: string;
    asset?: string;
  },
) {
  return clientApi<null>(token, `/v1/client/accounts/${accountId}/wallets/evm-transfers`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function recordPlatformWalletFunding(
  token: string,
  accountId: string,
  input: {
    wallet_id: string;
    direction: 'on_ramp' | 'off_ramp';
    method: 'stripe_card' | 'bridge_bank';
    chain: string;
    amount?: string;
    asset?: string;
    status?: 'started' | 'submitted' | 'confirmed' | 'requested';
    provider_status?: string;
  },
) {
  return clientApi<null>(token, `/v1/client/accounts/${accountId}/wallets/funding`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function initiateBankLink(token: string) {
  return clientApi<{ link_id: string; link_token: string; provider: string }>(
    token,
    '/v1/client/bank/links',
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function completeBankLink(
  token: string,
  linkId: string,
  publicToken: string,
  accountId?: string,
) {
  return clientApi<PlatformBankLink>(token, `/v1/client/bank/links/${linkId}/complete`, {
    method: 'POST',
    body: JSON.stringify({ public_token: publicToken, account_id: accountId }),
  });
}

export function listPlatformActivity(token: string) {
  return clientApi<{ items: PlatformActivityItem[] }>(token, '/v1/client/activity');
}

export interface PlatformConnection {
  provider: string;
  display_name: string;
  capability: string;
  region: string;
  status: string;
  verification_status: string;
  provider_status: string | null;
  fee_band: string;
  settlement_hint: string;
  href: string;
  description: string;
  enabled: boolean;
  configured: boolean;
  outstanding_requirements: string[];
}

export interface PlatformRailOption {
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
  quote: PlatformRailQuote | null;
  quote_error: string | null;
  uptime: {
    currency: string;
    overall_status: string;
    collection_status: string | null;
    payout_status: string | null;
  } | null;
  limits: {
    user_limit: string | null;
    remaining_amount: string | null;
    note: string | null;
  } | null;
}

export function listPlatformConnections(token: string, accountId: string) {
  return clientApi<{ connections: PlatformConnection[] }>(
    token,
    `/v1/client/accounts/${accountId}/connections`,
  );
}

export function openPlatformConnection(
  token: string,
  accountId: string,
  input: { provider: string; capability: string; email?: string },
) {
  return clientApi<PlatformConnection>(token, `/v1/client/accounts/${accountId}/connections`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listPlatformRails(
  token: string,
  accountId: string,
  input: { direction: 'onramp' | 'offramp'; amount?: string; fiat_currency?: string; asset?: string },
) {
  const params = new URLSearchParams({ direction: input.direction });
  if (input.amount) {
    params.set('amount', input.amount);
  }
  if (input.fiat_currency) {
    params.set('fiat_currency', input.fiat_currency);
  }
  if (input.asset) {
    params.set('asset', input.asset);
  }
  return clientApi<{ rails: PlatformRailOption[]; auto_routed: false }>(
    token,
    `/v1/client/accounts/${accountId}/rails?${params.toString()}`,
  );
}

export function quotePlatformRail(
  token: string,
  accountId: string,
  input: {
    provider: 'honeycoin' | 'avenia' | 'onmeta';
    direction: 'onramp' | 'offramp';
    amount: string;
    fiat_currency?: string;
  },
) {
  return clientApi<PlatformRailQuote>(token, `/v1/client/accounts/${accountId}/rails/quote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function initiatePlatformTransfer(
  token: string,
  accountId: string,
  input: { source_wallet_id: string; destination_wallet_id: string; amount: string },
) {
  return clientApi<PlatformTransfer>(token, `/v1/client/accounts/${accountId}/transfers`, {
    method: 'POST',
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify(input),
  });
}

export function getTransferPaymentInstructions(token: string, accountId: string, transferId: string) {
  return clientApi<PaymentInstructions>(
    token,
    `/v1/client/accounts/${accountId}/transfers/${transferId}/payment-instructions`,
  );
}

export function confirmPlatformTransfer(token: string, accountId: string, transferId: string, txHash: string) {
  return clientApi<PlatformTransfer>(token, `/v1/client/accounts/${accountId}/transfers/${transferId}/confirm`, {
    method: 'POST',
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({ tx_hash: txHash }),
  });
}

export function getKycStatus(token: string) {
  return clientApi<KycStatusResult>(token, '/v1/client/kyc/status');
}

export function initiateKyc(token: string, level = 'basic') {
  return clientApi<KycInitiateResult>(token, '/v1/client/kyc/initiate', {
    method: 'POST',
    body: JSON.stringify({ level }),
  });
}

export interface PlatformAccountVerification {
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

export function getPlatformAccountVerification(token: string, accountId: string) {
  return clientApi<PlatformAccountVerification>(
    token,
    `/v1/client/accounts/${accountId}/verification`,
  );
}

export function acceptPlatformVerificationTos(
  token: string,
  accountId: string,
  input: { email?: string; business_name?: string } = {},
) {
  return clientApi<PlatformAccountVerification>(
    token,
    `/v1/client/accounts/${accountId}/verification/tos`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function startPlatformAccountVerification(
  token: string,
  accountId: string,
  input: { email?: string; business_name?: string; redirect_uri?: string } = {},
) {
  return clientApi<PlatformAccountVerification>(
    token,
    `/v1/client/accounts/${accountId}/verification`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function isPendingBusinessAccount(account: PlatformAccount | null | undefined): boolean {
  return Boolean(account && account.type === 'business' && account.status !== 'active');
}

export interface BusinessApplication {
  application_id: string;
  account_id: string;
  legal_name: string;
  registration_number: string;
  country: string;
  applicant_relationship: string;
  status: string;
  partner_status: string;
  product_intent: {
    activity: string;
    intendedUse: string[];
    sourceOfFunds: string;
    expectedVolume: string;
    currencies: string[];
    regions: string[];
  };
  rejection_reason: string | null;
  can_continue: boolean;
  can_retry: boolean;
  created_at: string;
  updated_at: string;
  kyc_provider?: string;
  external_token?: string;
  redirect_url?: string;
}

export function applyForBusiness(
  token: string,
  input: {
    legal_name: string;
    registration_number: string;
    country: 'GBR' | 'USA' | 'IMN';
    applicant_relationship: 'representative' | 'director' | 'ubo';
    activity: string;
    intended_use: string[];
    source_of_funds: string;
    expected_volume: string;
    currencies: string[];
    regions: string[];
  },
) {
  return clientApi<BusinessApplication>(token, '/v1/client/business-applications', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getBusinessApplication(token: string, accountId: string) {
  return clientApi<BusinessApplication>(token, `/v1/client/business-applications/${accountId}`);
}

export function getBusinessKybToken(token: string, accountId: string) {
  return clientApi<BusinessApplication>(token, `/v1/client/business-applications/${accountId}/token`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function retryBusinessKyb(token: string, accountId: string) {
  return clientApi<BusinessApplication>(token, `/v1/client/business-applications/${accountId}/retry`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function quotePlatformSwap(
  token: string,
  accountId: string,
  input: {
    from_asset: string;
    to_asset: string;
    amount: string;
    slippage_bps: number;
    from_chain?: string;
    to_chain?: string;
    amount_side?: 'from' | 'to';
  },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/swaps/quote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function executePlatformSwap(
  token: string,
  accountId: string,
  input: { quote_id: string; user_token: string; idempotency_key: string },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/swaps`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function quotePlatformWalletTransfer(
  token: string,
  accountId: string,
  input: {
    amount: string;
    asset: string;
    to_address: string;
    destination_chain?: string;
    destination_asset?: string;
    slippage_bps?: number;
  },
) {
  return clientApi<PlatformWalletAction>(
    token,
    `/v1/client/accounts/${accountId}/wallet-transfers/quote`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function executePlatformWalletTransfer(
  token: string,
  accountId: string,
  input: {
    user_token: string;
    idempotency_key: string;
    quote_id?: string;
    amount?: string;
    asset?: string;
    chain?: string;
    to_address?: string;
  },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/wallet-transfers`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listPlatformEarnVaults(token: string, accountId: string) {
  return clientApi<{ vaults: PlatformEarnVault[] }>(
    token,
    `/v1/client/accounts/${accountId}/earn/vaults`,
  );
}

export function listPlatformEarnPositions(token: string, accountId: string) {
  return clientApi<{ positions: PlatformEarnPosition[] }>(
    token,
    `/v1/client/accounts/${accountId}/earn/positions`,
  );
}

export function createPlatformEarnDeposit(
  token: string,
  accountId: string,
  input: { vault_id: string; amount: string; user_token: string; idempotency_key: string },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/earn/deposits`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createPlatformEarnWithdraw(
  token: string,
  accountId: string,
  input: { vault_id: string; amount: string; user_token: string; idempotency_key: string },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/earn/withdrawals`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createPlatformEarnClaim(
  token: string,
  accountId: string,
  input: { vault_id: string; user_token: string; idempotency_key: string },
) {
  return clientApi<PlatformWalletAction>(token, `/v1/client/accounts/${accountId}/earn/claims`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface PlatformRailQuote {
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

export interface PlatformAveniaKyc {
  subject_type: string;
  status: string;
  provider_status: string;
  hosted_url: string | null;
  sub_account_id: string | null;
  capabilities: string[];
  outstanding_requirements: string[];
  rejection_reason: string | null;
  retryable: boolean;
}

export interface PlatformAveniaPixInfo {
  name: string | null;
  tax_id: string | null;
  bank_name: string | null;
  ispb: string | null;
  amount: string | null;
}

export interface PlatformRailOrder {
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

export interface PlatformHoneycoinBank {
  code: string;
  name: string;
}

export interface PlatformHoneycoinOperator {
  id: string;
  name: string;
  currency: string | null;
  country: string | null;
}

export function quotePlatformOnramp(
  token: string,
  accountId: string,
  input: {
    fiat_currency: string;
    amount: string;
    method?: 'momo' | 'bank' | 'opay';
    country_code?: string;
    provider?: 'honeycoin' | 'avenia' | 'onmeta';
  },
) {
  return clientApi<PlatformRailQuote>(token, `/v1/client/accounts/${accountId}/onramp/quote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createPlatformOnrampOrder(
  token: string,
  accountId: string,
  input: {
    quote_id: string;
    idempotency_key: string;
    charge_details?: {
      phone_number?: string;
      momo_operator_id?: string;
      email?: string;
    };
  },
) {
  return clientApi<PlatformRailOrder>(token, `/v1/client/accounts/${accountId}/onramp/orders`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function quotePlatformOfframp(
  token: string,
  accountId: string,
  input: {
    fiat_currency: string;
    amount: string;
    method?: 'momo' | 'bank' | 'paybill' | 'till';
    country_code?: string;
    provider?: 'honeycoin' | 'avenia' | 'onmeta';
  },
) {
  return clientApi<PlatformRailQuote>(token, `/v1/client/accounts/${accountId}/offramp/quote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createPlatformOfframpOrder(
  token: string,
  accountId: string,
  input: {
    quote_id: string;
    idempotency_key: string;
    payout_method: {
      account_name: string;
      account_number: string;
      code?: string;
      business_number?: string;
    };
  },
) {
  return clientApi<PlatformRailOrder>(token, `/v1/client/accounts/${accountId}/offramp/orders`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getPlatformRailOrder(
  token: string,
  accountId: string,
  direction: 'onramp' | 'offramp',
  orderId: string,
) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/${direction}/orders/${orderId}`,
  );
}

export function listPlatformRailOrders(token: string, accountId: string) {
  return clientApi<{ orders: PlatformRailOrder[] }>(
    token,
    `/v1/client/accounts/${accountId}/rails/orders`,
  );
}

export function getUnifiedRailOrder(token: string, accountId: string, orderId: string) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/rails/orders/${orderId}`,
  );
}

export function listHoneycoinBanks(token: string, accountId: string, country: string) {
  return clientApi<{ banks: PlatformHoneycoinBank[] }>(
    token,
    `/v1/client/accounts/${accountId}/corridors/honeycoin/banks?country=${encodeURIComponent(country)}`,
  );
}

export function listHoneycoinOperators(token: string, accountId: string, currency?: string) {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : '';
  return clientApi<{ operators: PlatformHoneycoinOperator[] }>(
    token,
    `/v1/client/accounts/${accountId}/corridors/honeycoin/momo-operators${query}`,
  );
}

export function listHoneycoinUptime(token: string, accountId: string, currency?: string) {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : '';
  return clientApi<{ currencies: Array<{ currency: string; overallStatus: string }> }>(
    token,
    `/v1/client/accounts/${accountId}/corridors/honeycoin/uptime${query}`,
  );
}

export function getAveniaKyc(token: string, accountId: string) {
  return clientApi<PlatformAveniaKyc>(token, `/v1/client/accounts/${accountId}/corridors/avenia/kyc`);
}

export function startAveniaKyc(token: string, accountId: string, redirectUrl?: string) {
  return clientApi<PlatformAveniaKyc>(token, `/v1/client/accounts/${accountId}/corridors/avenia/kyc`, {
    method: 'POST',
    body: JSON.stringify(redirectUrl ? { redirect_url: redirectUrl } : {}),
  });
}

export function importAveniaKyc(token: string, accountId: string, importToken: string) {
  return clientApi<PlatformAveniaKyc>(
    token,
    `/v1/client/accounts/${accountId}/corridors/avenia/kyc/import`,
    {
      method: 'POST',
      body: JSON.stringify({ import_token: importToken }),
    },
  );
}

export function quoteAveniaRail(
  token: string,
  accountId: string,
  input: { direction: 'onramp' | 'offramp'; amount: string; asset?: string },
) {
  return clientApi<PlatformRailQuote>(
    token,
    `/v1/client/accounts/${accountId}/corridors/avenia/quote`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function createAveniaOrder(
  token: string,
  accountId: string,
  input: {
    quote_id: string;
    idempotency_key: string;
    pix_key?: string;
    pix_message?: string;
    permit?: {
      r: string;
      s: string;
      v: number;
      nonce: number;
      deadline: number;
    };
  },
) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/corridors/avenia/orders`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export interface PlatformOnmetaKyc {
  subject_type: string;
  status: string;
  provider_status: string;
  hosted_url: string | null;
  email: string | null;
  capabilities: string[];
  outstanding_requirements: string[];
  rejection_reason: string | null;
  retryable: boolean;
}

export interface PlatformOnmetaLimits {
  user_limit: string;
  remaining_amount: string;
  note: string;
}

export function getOnmetaKyc(token: string, accountId: string) {
  return clientApi<PlatformOnmetaKyc>(token, `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`);
}

export function startOnmetaKyc(
  token: string,
  accountId: string,
  input: { email: string; redirect_url?: string },
) {
  return clientApi<PlatformOnmetaKyc>(token, `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function quoteOnmetaRail(
  token: string,
  accountId: string,
  input: { direction: 'onramp' | 'offramp'; amount: string; method?: 'INR_UPI' | 'INR_IMPS' },
) {
  return clientApi<PlatformRailQuote>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/quote`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function createOnmetaOrder(
  token: string,
  accountId: string,
  input: {
    quote_id: string;
    idempotency_key: string;
    payment_mode?: 'INR_UPI' | 'INR_IMPS';
    bank_details?: { account_number: string; ifsc: string; account_name?: string };
    upi?: { upi_id: string; name?: string };
  },
) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/orders`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function submitOnmetaUtr(token: string, accountId: string, orderId: string, utr: string) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/orders/${orderId}/utr`,
    {
      method: 'POST',
      body: JSON.stringify({ utr }),
    },
  );
}

export function submitOnmetaTxHash(token: string, accountId: string, orderId: string, txHash: string) {
  return clientApi<PlatformRailOrder>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/orders/${orderId}/tx-hash`,
    {
      method: 'POST',
      body: JSON.stringify({ tx_hash: txHash }),
    },
  );
}

export function getOnmetaLimits(token: string, accountId: string) {
  return clientApi<PlatformOnmetaLimits>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/limits`,
  );
}

export function linkOnmetaBank(
  token: string,
  accountId: string,
  input: { account_number: string; ifsc: string; account_name?: string },
) {
  return clientApi<{ status: string; reference_number: string | null }>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/banks`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function linkOnmetaUpi(token: string, accountId: string, input: { upi_id: string; name?: string }) {
  return clientApi<{ status: string; upi_id: string }>(
    token,
    `/v1/client/accounts/${accountId}/corridors/onmeta/upi`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function lookupAveniaPix(token: string, accountId: string, pixKey: string) {
  return clientApi<PlatformAveniaPixInfo>(
    token,
    `/v1/client/accounts/${accountId}/corridors/avenia/pix-info?pix_key=${encodeURIComponent(pixKey)}`,
  );
}

export function shortAddress(value: string, size = 6): string {
  if (value.length <= size * 2 + 1) {
    return value;
  }
  return `${value.slice(0, size)}...${value.slice(-size)}`;
}

export interface BusinessWallet {
  ref: string;
  nickname: string | null;
  currency: string;
  available: string;
  available_cents: string;
  status: string | null;
}

export interface BusinessWalletsResponse {
  linked: boolean;
  environment: 'beta' | 'omega' | 'production' | null;
  money_movement_enabled: boolean;
  business_name: string | null;
  wallets: BusinessWallet[];
}

export interface BusinessCounterparty {
  account_id: string;
  display_name: string;
  business_name: string | null;
}

export interface BusinessPaymentRecord {
  id: string;
  kind: 'instant' | 'escrow' | 'fee' | 'deposit' | 'internal';
  direction: 'in' | 'out' | 'internal';
  counterparty_name: string | null;
  sender_wallet_ref: string | null;
  amount: string;
  amount_cents: string;
  currency: string;
  status: string;
  provider_status: string | null;
  description: string | null;
  provider_payment_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface EscrowAgreementRecord {
  id: string;
  role: 'payer' | 'recipient';
  counterparty_name: string | null;
  trade_ref: string | null;
  milestone_ref: string | null;
  amount: string;
  amount_cents: string;
  currency: string;
  fee_cents: string | null;
  status: string;
  provider_status: string | null;
  description: string | null;
  initiated_locally: boolean;
  cancellation_requested_by_us: boolean;
  created_at: string;
  updated_at: string;
}

export function listBusinessWallets(token: string, accountId: string) {
  return clientApi<BusinessWalletsResponse>(token, `/v1/client/accounts/${accountId}/business-wallets`);
}

export function listBusinessPayments(token: string, accountId: string) {
  return clientApi<{ payments: BusinessPaymentRecord[] }>(token, `/v1/client/accounts/${accountId}/business-payments`);
}

export function listBusinessCounterparties(token: string, accountId: string) {
  return clientApi<{ counterparties: BusinessCounterparty[] }>(
    token,
    `/v1/client/accounts/${accountId}/counterparties`,
  );
}

export function sendBusinessPayment(
  token: string,
  accountId: string,
  input: {
    recipient_account_id: string;
    sender_wallet_ref?: string;
    amount: string;
    description?: string;
  },
) {
  return clientApi<{ payment: BusinessPaymentRecord }>(token, `/v1/client/accounts/${accountId}/business-payments`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listEscrows(token: string, accountId: string) {
  return clientApi<{ escrows: EscrowAgreementRecord[] }>(token, `/v1/client/accounts/${accountId}/escrows`);
}

export function createEscrow(
  token: string,
  accountId: string,
  input: {
    recipient_account_id: string;
    initiator: 'payer' | 'recipient';
    wallet_ref?: string;
    amount: string;
    description?: string;
    trade_ref?: string | null;
    milestone_ref?: string | null;
  },
) {
  return clientApi<{ escrow: EscrowAgreementRecord }>(token, `/v1/client/accounts/${accountId}/escrows`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function escrowAction(
  token: string,
  accountId: string,
  escrowId: string,
  action: 'accept' | 'decline' | 'fulfil' | 'cancel',
  input: { wallet_ref?: string } = {},
) {
  return clientApi<{ escrow: EscrowAgreementRecord }>(
    token,
    `/v1/client/accounts/${accountId}/escrows/${escrowId}/${action}`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

export interface SafeContractCall {
  to: string;
  data: string;
  value: string;
  chain_id: number;
}

export interface SafeProposalView {
  id: string;
  kind: string;
  status: string;
  display_currency: string;
  asset: string;
  token_contract: string;
  chain: string;
  chain_name: string;
  chain_id: number;
  recipient: string;
  amount_base: string;
  decimals: number;
  nonce: number;
  safe_tx_hash: string;
  execution_tx_hash: string | null;
  signatures?: { signer: string; signature: string }[];
  rheza_will_execute: boolean;
  executable_on_chain: boolean | null;
  notice: string | null;
}

export interface SafeAccountView {
  id: string;
  kind: string;
  chain: string;
  chain_name: string;
  chain_id: number;
  address: string;
  deployment_status: string;
  deployment_tx_hash: string | null;
  owners: string[];
  threshold: number;
  deployed: boolean;
  proposals: SafeProposalView[];
  limitation: string;
}

export function listAccountSafes(token: string, accountId: string) {
  return clientApi<{
    safes: SafeAccountView[];
    limitation: string;
    organization_wallet: string;
  }>(token, `/v1/client/accounts/${accountId}/safes`);
}

export function createAccountSafe(
  token: string,
  accountId: string,
  input: { kind: 'treasury' | 'trade'; owners: string[]; threshold: number },
) {
  return clientApi<{ safe: SafeAccountView; deployment: SafeContractCall | null }>(
    token,
    `/v1/client/accounts/${accountId}/safes`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function recordSafeDeployment(token: string, accountId: string, safeId: string, txHash: string) {
  return clientApi<{ safe: SafeAccountView; deployment: SafeContractCall | null }>(
    token,
    `/v1/client/accounts/${accountId}/safes/${safeId}/deployment`,
    { method: 'POST', body: JSON.stringify({ tx_hash: txHash }) },
  );
}

export function createSafeProposal(
  token: string,
  accountId: string,
  safeId: string,
  input: { kind: 'transfer'; recipient: string; amount_cents: string },
) {
  return clientApi<{
    proposal: SafeProposalView;
    safe_tx_hash: string;
    typed_data: Record<string, unknown>;
  }>(token, `/v1/client/accounts/${accountId}/safes/${safeId}/proposals`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function signSafeProposal(
  token: string,
  accountId: string,
  safeId: string,
  proposalId: string,
  signature: string,
) {
  return clientApi<{ proposal: SafeProposalView }>(
    token,
    `/v1/client/accounts/${accountId}/safes/${safeId}/proposals/${proposalId}/signatures`,
    { method: 'POST', body: JSON.stringify({ signature, publish: false }) },
  );
}

export function safeExecutionCall(token: string, accountId: string, safeId: string, proposalId: string) {
  return clientApi<{ execution: SafeContractCall }>(
    token,
    `/v1/client/accounts/${accountId}/safes/${safeId}/proposals/${proposalId}/execution-call`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function recordSafeExecution(
  token: string,
  accountId: string,
  safeId: string,
  proposalId: string,
  txHash: string,
) {
  return clientApi<{ proposal: SafeProposalView; settles_trade: boolean; reason: string }>(
    token,
    `/v1/client/accounts/${accountId}/safes/${safeId}/proposals/${proposalId}/execution`,
    { method: 'POST', body: JSON.stringify({ tx_hash: txHash }) },
  );
}

export function reconcileSafeProposal(token: string, accountId: string, safeId: string, proposalId: string) {
  return clientApi<{ proposal: SafeProposalView; settles_trade: boolean; reason: string }>(
    token,
    `/v1/client/accounts/${accountId}/safes/${safeId}/proposals/${proposalId}/reconcile`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function safeViewChallenge(token: string, safeId: string, address: string) {
  const query = new URLSearchParams({ address });
  return clientApi<{ challenge: string; expiresAt: string }>(
    token,
    `/v1/client/safes/${safeId}/view-challenge?${query.toString()}`,
  );
}

export interface ServerWorkspace {
  id: string;
  status: string;
  initiator_account_id: string;
  counterparty_account_id: string | null;
}

export interface ServerTradeSummary {
  id: string;
  reference: string;
  goods: string;
  usd_cents: string;
  commercial_phase: string;
  escrow_status: string;
  your_role: 'importer' | 'exporter' | 'guest';
  importer_signed_at: string | null;
  exporter_signed_at: string | null;
  frozen: boolean;
  milestones: { id: string; title: string; usd_cents: string; evidence_kind: string; task_status: string }[];
  documents: { id: string; milestone_id: string | null }[];
}

export interface ServerTradeParticipant {
  id: string;
  user_id: string | null;
  email: string | null;
  name: string;
  organization: string;
  access: 'view_message' | 'view_message_attach';
}

export interface ServerTermsVersion {
  id: string;
  version: number;
  note: string;
  body_sha256: string | null;
  importer_signed_at: string | null;
  exporter_signed_at: string | null;
  locked_at: string | null;
  body: {
    goods: string;
    usd_cents: string;
    reviewer_name: string;
    funding_deadline: string | null;
    performance_deadline: string | null;
    milestones: { title: string; usd_cents: string; evidence_kind: string; dispute_window_days: number; position: number }[];
  };
}

export interface ServerTradeMessage {
  id: string;
  body: string;
  author_user_id: string;
  author_role: 'importer' | 'exporter' | 'guest';
  created_at: string;
}

export interface ServerTradeActivity {
  id: string;
  body: string;
  created_at: string;
}

export interface ServerTradeDocument {
  id: string;
  name: string;
  milestone_id: string | null;
  media_type: string;
  size_bytes: number;
  sha256: string | null;
  stored: boolean;
  added_at: string;
}

export interface ServerDirectFunding {
  id: string;
  tx_hash: string;
  from_address: string;
  usd_cents: string;
  token_symbol: string;
  status: 'submitted' | 'confirmed' | 'unmatched' | 'rejected' | 'reverted';
  confirmations: number;
  failure_reason: string | null;
  escrow_funding: boolean;
  created_at: string;
}

export interface ServerTradeDetail {
  id: string;
  workspace_id: string;
  reference: string;
  goods: string;
  usd_cents: string;
  escrow_status: string;
  commercial_phase: string;
  reviewer_name: string;
  effective_terms_version_id: string | null;
  recorded_funding_cents: string;
  confirmed_funded_cents: string;
  escrow_on_chain: boolean;
  your_role: 'importer' | 'exporter' | 'guest';
  importer_name: string;
  importer_verification?: 'unverified' | 'kyb_verified';
  importer_financial_access?: 'unavailable' | 'eligible';
  exporter_name: string;
  exporter_verification?: 'unverified' | 'kyb_verified';
  exporter_financial_access?: 'unavailable' | 'eligible';
  frozen_at: string | null;
  freeze_lift_importer_at: string | null;
  freeze_lift_exporter_at: string | null;
  milestones: {
    id: string;
    title: string;
    usd_cents: string;
    evidence_kind: string;
    dispute_window_days: number;
    task_status: string;
  }[];
  messages: ServerTradeMessage[];
  documents: ServerTradeDocument[];
  participants: ServerTradeParticipant[];
  activity: ServerTradeActivity[];
  finance: { kind: string; payload: Record<string, unknown> } | null;
  safe: {
    safe_id: string | null;
    address: string | null;
    deployment_status: string | null;
    threshold: number | null;
    owners_match: boolean;
    chain: string | null;
    chain_name: string | null;
    chain_id: number | null;
    signers: { importer: string; exporter: string; third: string };
  } | null;
  direct_fundings: ServerDirectFunding[];
  /** Effective amount less confirmed funding and reports still waiting for a receipt. */
  funding_open_cents: string;
  proposals: {
    id: string;
    kind: string;
    status: string;
    milestone_id: string | null;
    terms_version_id: string | null;
  }[];
  terms_versions: ServerTermsVersion[];
  ramp_records?: { id: string; usd_cents: string; status: string; provider: string }[];
  catalogue: ServerTradeCatalogue;
}

export function listWorkspaces(token: string) {
  return clientApi<{ workspaces: ServerWorkspace[] }>(token, '/v1/client/workspaces');
}

export function createWorkspace(
  token: string,
  input: { account_id: string; counterparty_account_id?: string | null; counterparty_email?: string | null },
) {
  return clientApi<{ workspace: { id: string; status: string }; invitation_token: string | null; email_sent: boolean }>(
    token,
    '/v1/client/workspaces',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function inviteToWorkspace(
  token: string,
  workspaceId: string,
  input: { counterparty_email?: string | null; counterparty_account_id?: string | null },
) {
  return clientApi<{ invitation_token: string; email_sent: boolean }>(
    token,
    `/v1/client/workspaces/${workspaceId}/invitations`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function acceptWorkspaceInvitation(token: string, invitationToken: string, accountId: string | null) {
  return clientApi<{ workspace_id: string | null; status: string }>(
    token,
    `/v1/client/workspaces/invitations/${encodeURIComponent(invitationToken)}/accept`,
    { method: 'POST', body: JSON.stringify({ account_id: accountId }) },
  );
}

export function declineWorkspaceInvitation(token: string, invitationToken: string) {
  return clientApi<{ status: string }>(
    token,
    `/v1/client/workspaces/invitations/${encodeURIComponent(invitationToken)}/decline`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export type InvitationPreview =
  | { state: 'pending'; purpose: 'counterparty' | 'member'; expires_at: string; inviting_business_name: string }
  | { state: 'accepted' | 'expired' | 'revoked' | 'declined' };

export interface WorkspaceInvitationSummary {
  id: string;
  purpose: 'counterparty' | 'member';
  email: string | null;
  target_account_id: string | null;
  state: 'pending' | 'accepted' | 'expired' | 'revoked' | 'declined';
  expires_at: string;
}

export interface WorkspaceDetail {
  id: string;
  status: string;
  your_role: 'admin' | 'member';
  initiator: {
    account_id: string;
    display_name: string;
    verification?: 'unverified' | 'kyb_verified';
    financial_access?: 'unavailable' | 'eligible';
  };
  counterparty: {
    account_id: string;
    display_name: string;
    verification?: 'unverified' | 'kyb_verified';
    financial_access?: 'unavailable' | 'eligible';
  } | null;
  members: { user_id: string; role: 'admin' | 'member'; account_id: string | null; represents_business: boolean }[];
  invitations?: WorkspaceInvitationSummary[];
}

export interface WorkspaceConversationMessage {
  id: string;
  body: string;
  author_user_id: string;
  created_at: string;
}

export function previewWorkspaceInvitation(token: string, invitationToken: string) {
  return clientApi<InvitationPreview>(
    token,
    `/v1/client/workspaces/invitations/${encodeURIComponent(invitationToken)}`,
  );
}

export function readWorkspace(token: string, workspaceId: string) {
  return clientApi<{ workspace: WorkspaceDetail }>(token, `/v1/client/workspaces/${workspaceId}`);
}

export function listWorkspaceMessages(token: string, workspaceId: string) {
  return clientApi<{ messages: WorkspaceConversationMessage[] }>(token, `/v1/client/workspaces/${workspaceId}/messages`);
}

export function postWorkspaceMessage(token: string, workspaceId: string, body: string) {
  return clientApi<{ posted: boolean }>(token, `/v1/client/workspaces/${workspaceId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

export function renewWorkspaceInvitation(token: string, workspaceId: string, invitationId: string) {
  return clientApi<{ invitation_token: string; invitation_id: string; email_sent: boolean }>(
    token,
    `/v1/client/workspaces/${workspaceId}/invitations/${invitationId}/renew`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function associateWorkspaceBusiness(token: string, workspaceId: string, accountId: string) {
  return clientApi<{ associated: boolean; counterparty_account_id: string | null }>(
    token,
    `/v1/client/workspaces/${workspaceId}/association`,
    { method: 'POST', body: JSON.stringify({ account_id: accountId }) },
  );
}

export function listWorkspaceTrades(token: string, workspaceId: string) {
  return clientApi<{ trades: ServerTradeSummary[] }>(token, `/v1/client/workspaces/${workspaceId}/trades`);
}

export function readServerTrade(token: string, tradeId: string) {
  return clientApi<{ trade: ServerTradeDetail }>(token, `/v1/client/trades/${tradeId}`);
}

export interface ServerCatalogueLeg {
  position: 1 | 2;
  goods: string;
  usd_cents: string;
  quantity: string;
  incoterm: string;
  load_port: string;
  discharge_port: string;
}

export interface ServerCatalogueGate {
  id: string;
  position: number;
  catalogue_id: string;
  module: string;
  title: string;
  leg: 1 | 2;
  optional: boolean;
  depends_on: string | null;
  result: string;
  result_note: string;
  objection_note: string | null;
  arbiter_direction: string | null;
  arbiter_note: string;
  usd_cents: string;
  document_id: string | null;
  evidence_sha256: string | null;
  frozen: boolean;
  record_notice: string;
}

export interface ServerTradeCatalogue {
  version: string;
  record_notice: string;
  templates: { id: 'A' | 'B' | 'C'; label: string; modules: string[] }[];
  modules: { id: string; title: string }[];
  template: 'A' | 'B' | 'C' | null;
  custody_route: 'bank_fiat' | 'regulated_stablecoin' | null;
  custody_holder: string;
  financed: boolean;
  include_conditional: boolean;
  selected_modules: string[];
  arbiter_name: string;
  arbiter_email: string;
  legs: ServerCatalogueLeg[];
  checks: { id: string; check_id: string; title: string; evidence: string; status: string; note: string }[];
  schedule: null | {
    id: string;
    version: number;
    body_sha256: string;
    importer_signed_at: string | null;
    exporter_signed_at: string | null;
    locked_at: string | null;
    gates: ServerCatalogueGate[];
  };
}

export type CatalogueShapeInput = {
  template: 'A' | 'B' | 'C';
  custody_route: 'bank_fiat' | 'regulated_stablecoin';
  custody_holder: string;
  financed: boolean;
  include_conditional: boolean;
  modules: string[];
  arbiter_name: string;
  arbiter_email: string;
  legs: ServerCatalogueLeg[];
};

export function saveTradeCatalogue(token: string, tradeId: string, input: CatalogueShapeInput) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function setTradeCatalogueCheck(
  token: string,
  tradeId: string,
  input: { check_id: string; status: 'open' | 'passed' | 'not_applicable'; note?: string },
) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/checks`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function signTradeCatalogue(token: string, tradeId: string) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/sign`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function recordCatalogueGateResult(
  token: string,
  tradeId: string,
  gateId: string,
  input: { result: 'pass' | 'fail' | 'adjust'; note?: string },
) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/gates/${gateId}/result`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function openCatalogueObjection(token: string, tradeId: string, gateId: string, note: string) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/gates/${gateId}/objection`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export function recordCatalogueDirection(
  token: string,
  tradeId: string,
  gateId: string,
  input: { direction: 'release' | 'partial' | 'hold' | 'refund'; note?: string; usd_cents: string },
) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/gates/${gateId}/direction`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function attachCatalogueEvidence(token: string, tradeId: string, gateId: string, documentId: string) {
  return clientApi<{ catalogue: ServerTradeCatalogue }>(token, `/v1/client/trades/${tradeId}/catalogue/gates/${gateId}/evidence`, {
    method: 'POST',
    body: JSON.stringify({ document_id: documentId }),
  });
}

export function signServerTerms(token: string, tradeId: string, termsVersionId: string) {
  return clientApi<{ effective: boolean; escrow_status: string }>(token, `/v1/client/trades/${tradeId}/signatures`, {
    method: 'POST',
    body: JSON.stringify({ terms_version_id: termsVersionId }),
  });
}

export function proposeServerTerms(
  token: string,
  tradeId: string,
  input: {
    note: string;
    goods: string;
    usd_cents: string;
    reviewer_name: string;
    funding_deadline: string | null;
    performance_deadline: string | null;
    milestones: { title: string; usd_cents: string; evidence_kind: string; dispute_window_days: 7 | 14 }[];
  },
) {
  return clientApi<{ terms_version_id: string; version: number }>(token, `/v1/client/trades/${tradeId}/terms`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function recordServerFunding(token: string, tradeId: string, amountCents: string) {
  return clientApi<{
    recorded_cents: string;
    confirmed_funded_cents: string;
    escrow_status: string;
    on_chain: false;
  }>(token, `/v1/client/trades/${tradeId}/funding-record`, {
    method: 'POST',
    body: JSON.stringify({ amount_cents: amountCents }),
  });
}

export function recordServerRamp(token: string, tradeId: string, amountCents: string) {
  return clientApi<{
    id: string;
    provider: string;
    usd_cents: string;
    status: string;
    escrow: 'safe';
    on_chain: false;
    money_movement: false;
    capabilities: {
      withdrawal: string;
      embedded_onboarding: string;
      nddid_allowlist: string;
      programmable_escrow: string;
    };
  }>(token, `/v1/client/trades/${tradeId}/ramp-records`, {
    method: 'POST',
    body: JSON.stringify({ amount_cents: amountCents }),
  });
}

export function postServerTradeMessage(token: string, tradeId: string, body: string) {
  return clientApi<{ message_id: string }>(token, `/v1/client/trades/${tradeId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
}

export function postServerTradeDocument(
  token: string,
  tradeId: string,
  input: { name: string; media_type: string; size_bytes: number; milestone_id: string | null },
) {
  return clientApi<{ document_id: string }>(token, `/v1/client/trades/${tradeId}/documents`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function addServerTradeParticipant(
  token: string,
  tradeId: string,
  input: { email: string; name: string; organization: string; access: 'view_message' | 'view_message_attach' },
) {
  return clientApi<{ participant: { id: string } }>(token, `/v1/client/trades/${tradeId}/participants`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function raiseServerDispute(token: string, tradeId: string, reason: string) {
  return clientApi<{ commercial_phase: string }>(token, `/v1/client/trades/${tradeId}/disputes`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function liftServerFreeze(token: string, tradeId: string) {
  return clientApi<{ frozen: boolean; commercial_phase: string }>(token, `/v1/client/trades/${tradeId}/freeze-lift`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function recordServerRuling(token: string, tradeId: string) {
  return clientApi<{ frozen: boolean; commercial_phase: string }>(token, `/v1/client/trades/${tradeId}/ruling`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function createServerSettlementProposal(
  token: string,
  tradeId: string,
  input: { kind: 'funding' | 'release' | 'refund'; milestone_id?: string | null },
) {
  return clientApi<{ proposal_id: string; status: string; on_chain: false }>(
    token,
    `/v1/client/trades/${tradeId}/settlement-proposals`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function recordServerSafeSigners(token: string, tradeId: string, owners: [string, string, string]) {
  return clientApi<{ terms_version_id: string }>(token, `/v1/client/trades/${tradeId}/safe-signers`, {
    method: 'POST',
    body: JSON.stringify({ owners }),
  });
}

export function deployServerTradeSafe(token: string, tradeId: string) {
  return clientApi<{
    safe_id: string;
    terms_version_id: string;
    address: string;
    deployment_status: string;
    deployed: boolean;
    deployment: SafeContractCall | null;
  }>(token, `/v1/client/trades/${tradeId}/safe`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function recordTradeSafeDeployment(token: string, tradeId: string, txHash: string) {
  return clientApi<{ safe_id: string; deployment_status: string; deployed: boolean }>(
    token,
    `/v1/client/trades/${tradeId}/safe/deployment`,
    { method: 'POST', body: JSON.stringify({ tx_hash: txHash }) },
  );
}

export interface DirectFundingCall {
  call: SafeContractCall;
  from_address: string;
  recipient: string;
  token_symbol: string;
  token_address: string;
  decimals: number;
  chain: string;
  chain_name: string;
  usd_cents: string;
  amount_base: string;
}

export function prepareDirectFunding(token: string, tradeId: string, input: { from_address: string; usd_cents: string }) {
  return clientApi<DirectFundingCall>(token, `/v1/client/trades/${tradeId}/direct-funding/call`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function reportDirectFunding(
  token: string,
  tradeId: string,
  input: { tx_hash: string; from_address: string; usd_cents: string },
) {
  return clientApi<{ funding: ServerDirectFunding }>(token, `/v1/client/trades/${tradeId}/direct-funding`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface TradeDocumentUpload {
  method: 'PUT';
  url: string;
  headers: Record<string, string>;
  expires_at: string;
}

export function requestTradeDocumentUpload(
  token: string,
  tradeId: string,
  input: { name: string; media_type: string; size_bytes: number; sha256: string; milestone_id: string | null },
) {
  return clientApi<{ document: ServerTradeDocument; upload: TradeDocumentUpload }>(
    token,
    `/v1/client/trades/${tradeId}/documents/uploads`,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function completeTradeDocumentUpload(token: string, tradeId: string, documentId: string) {
  return clientApi<{ document: ServerTradeDocument }>(
    token,
    `/v1/client/trades/${tradeId}/documents/${documentId}/complete`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function tradeDocumentDownload(token: string, tradeId: string, documentId: string) {
  return clientApi<{ document: ServerTradeDocument; download: { url: string; expires_at: string } }>(
    token,
    `/v1/client/trades/${tradeId}/documents/${documentId}/download`,
  );
}

export interface ServerTradeListItem extends ServerTradeSummary {
  workspace_id: string;
  importer_name: string;
  exporter_name: string;
}

export function listAllServerTrades(token: string) {
  return clientApi<{ trades: ServerTradeListItem[] }>(token, '/v1/client/trades');
}

export interface SafeOwnerProof {
  address: string;
  challenge: string;
  view_signature: string;
}

export function ownerTypedData(token: string, safeId: string, proof: SafeOwnerProof, proposalId: string) {
  return clientApi<{ safe_tx_hash: string; typed_data: Record<string, unknown> }>(
    token,
    `/v1/client/safes/${safeId}/owner-typed-data`,
    { method: 'POST', body: JSON.stringify({ ...proof, proposal_id: proposalId }) },
  );
}

export function ownerSignProposal(
  token: string,
  safeId: string,
  proof: SafeOwnerProof,
  proposalId: string,
  safeSignature: string,
) {
  return clientApi<{ proposal: SafeProposalView }>(token, `/v1/client/safes/${safeId}/owner-signatures`, {
    method: 'POST',
    body: JSON.stringify({ ...proof, proposal_id: proposalId, safe_signature: safeSignature, publish: false }),
  });
}

export function ownerExecutionCall(token: string, safeId: string, proof: SafeOwnerProof, proposalId: string) {
  return clientApi<{ execution: SafeContractCall | null }>(token, `/v1/client/safes/${safeId}/owner-execution-call`, {
    method: 'POST',
    body: JSON.stringify({ ...proof, proposal_id: proposalId }),
  });
}

export function ownerRecordExecution(
  token: string,
  safeId: string,
  proof: SafeOwnerProof,
  proposalId: string,
  txHash: string,
) {
  return clientApi<{ proposal: SafeProposalView; settles_trade: boolean; reason: string }>(
    token,
    `/v1/client/safes/${safeId}/owner-execution`,
    { method: 'POST', body: JSON.stringify({ ...proof, proposal_id: proposalId, tx_hash: txHash }) },
  );
}

export function createWorkspaceTrade(
  token: string,
  workspaceId: string,
  input: {
    role: 'importer' | 'exporter';
    goods: string;
    usd_cents: string;
    reference: string;
    reviewer_name: string;
    milestones: { title: string; usd_cents: string; evidence_kind: string }[];
    participants?: {
      user_id?: string | null;
      email?: string | null;
      name: string;
      organization: string;
      access: 'view_message' | 'view_message_attach';
    }[];
  },
) {
  return clientApi<{ trade_id: string }>(token, `/v1/client/workspaces/${workspaceId}/trades`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function openSafeAsOwner(
  token: string,
  safeId: string,
  input: { address: string; challenge: string; view_signature: string },
) {
  return clientApi<{ safe: SafeAccountView }>(token, `/v1/client/safes/${safeId}/owner-view`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
