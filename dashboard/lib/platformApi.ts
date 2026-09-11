import { API_BASE } from './config';

export interface PlatformAccount {
  account_id: string;
  type: string;
  display_name: string;
  role: string;
  status: string;
  active?: boolean;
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
  kind: 'transfer' | 'order' | 'bank_link' | 'wallet';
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
    headers['Idempotency-Key'] = crypto.randomUUID();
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
    throw new Error(detail);
  }
  return body as T;
}

export function listPlatformAccounts(token: string) {
  return clientApi<{ accounts: PlatformAccount[] }>(token, '/v1/client/accounts');
}

export function getPlatformSession(token: string) {
  return clientApi<PlatformSession>(token, '/v1/client/session');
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

export function initiatePlatformTransfer(
  token: string,
  input: { source_wallet_id: string; destination_wallet_id: string; amount: string },
) {
  return clientApi<PlatformTransfer>(token, '/v1/client/transfers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getTransferPaymentInstructions(token: string, transferId: string) {
  return clientApi<PaymentInstructions>(
    token,
    `/v1/client/transfers/${transferId}/payment-instructions`,
  );
}

export function confirmPlatformTransfer(token: string, transferId: string, txHash: string) {
  return clientApi<PlatformTransfer>(token, `/v1/client/transfers/${transferId}/confirm`, {
    method: 'POST',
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

export function canMoveMoney(role: string | undefined | null, status?: string | null): boolean {
  if (status && status !== 'active') {
    return false;
  }
  return role === 'owner' || role === 'admin';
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

export function shortAddress(value: string, size = 6): string {
  if (value.length <= size * 2 + 1) {
    return value;
  }
  return `${value.slice(0, size)}…${value.slice(-size)}`;
}

export async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}
