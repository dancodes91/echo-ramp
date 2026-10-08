import type { ApiProblem } from '../types.js';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly problem?: ApiProblem,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export function userMessageFromProblem(problem: ApiProblem): string {
  switch (problem.error_code) {
    case 'session_expired':
      return 'Your session has expired. Please start again from your app.';
    case 'quote_expired':
      return 'This quote has expired. Request a new quote to continue.';
    case 'account_switch_not_allowed':
      return 'You can only switch accounts before funding starts.';
    case 'account_access_denied':
    case 'insufficient_account_role':
      return 'You do not have permission to use that account.';
    case 'compliance_blocked':
      return 'We cannot continue due to compliance requirements.';
    case 'rate_limit_exceeded':
      return 'Too many requests. Please wait a moment and try again.';
    case 'invalid_wallet_address':
    case 'invalid_address':
      return 'Please enter a valid XRPL wallet address.';
    case 'identity_conflict':
      return 'This wallet login is already linked to a different Rheza account.';
    default:
      return problem.detail || problem.title || 'Something went wrong. Please try again.';
  }
}

async function parseProblem(response: Response): Promise<ApiProblem | undefined> {
  try {
    const body = (await response.json()) as ApiProblem & { error?: { code: string; message: string } };
    if (body.error_code) {
      return body;
    }
    if (body.error) {
      return {
        type: 'about:blank',
        title: 'Error',
        status: response.status,
        detail: body.error.message,
        error_code: body.error.code,
      };
    }
  } catch {
    // ignore
  }
  return undefined;
}

export interface ApiClientConfig {
  baseUrl: string;
  getToken: () => string | null;
}

const UUID_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function idempotencyKeyFromBody(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('idempotency_key' in body)) {
    return null;
  }
  const key = (body as { idempotency_key?: unknown }).idempotency_key;
  if (typeof key === 'string' && UUID_KEY.test(key)) {
    return key;
  }
  return null;
}

export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; idempotent?: boolean; bearer?: string } = {},
  ): Promise<T> {
    const token = options.bearer ?? this.config.getToken();
    if (!token) {
      throw new ApiClientError('Not authenticated', 401, 'unauthorized');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };

    let body: string | undefined;
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    if (options.idempotent !== false && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['Idempotency-Key'] = idempotencyKeyFromBody(options.body) ?? crypto.randomUUID();
    }

    const url = `${this.config.baseUrl.replace(/\/$/, '')}${path}`;
    const response = await fetch(url, { method, headers, body });

    if (!response.ok) {
      const problem = await parseProblem(response);
      const code = problem?.error_code ?? 'api_error';
      const message = problem ? userMessageFromProblem(problem) : `Request failed (${response.status})`;
      throw new ApiClientError(message, response.status, code, problem);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  getSession() {
    return this.request<import('../types.js').ClientSession>('GET', '/v1/client/session', {
      idempotent: false,
    });
  }

  initiateKyc(level: 'basic' | 'advanced' = 'basic') {
    return this.request<{
      kyc_provider: string;
      external_token: string;
      applicant_id: string;
      redirect_url: string;
      level: string;
    }>('POST', '/v1/client/kyc/initiate', { body: { level } });
  }

  getKycStatus() {
    return this.request<{
      status: string;
      level: string;
      sumsub_applicant_id: string | null;
      rejection_reason: string | null;
    }>('GET', '/v1/client/kyc/status', { idempotent: false });
  }

  listWallets() {
    return this.request<{ wallets: import('../types.js').ClientSession['wallets'] }>(
      'GET',
      '/v1/client/wallets',
      { idempotent: false },
    );
  }

  registerWallet(input: { address: string; chain?: string; asset?: string }) {
    return this.request<{ id: string; address: string; chain: string; asset: string; status: string }>(
      'POST',
      '/v1/client/wallets',
      { body: { address: input.address, chain: input.chain ?? 'XRPL', asset: input.asset } },
    );
  }

  initiateBankLink(provider = 'plaid_us') {
    return this.request<{ link_id: string; link_token: string; provider: string }>(
      'POST',
      '/v1/client/bank/links',
      { body: { provider } },
    );
  }

  completeBankLink(linkId: string, publicToken: string, accountId?: string) {
    return this.request<{ id: string; provider: string; masked_account_number: string | null; status: string }>(
      'POST',
      `/v1/client/bank/links/${linkId}/complete`,
      { body: { public_token: publicToken, account_id: accountId } },
    );
  }

  listBankAccounts() {
    return this.request<{
      accounts: Array<{
        id: string;
        provider: string;
        masked_account_number: string | null;
        institution_name: string | null;
        status: string;
      }>;
    }>('GET', '/v1/client/bank/accounts', { idempotent: false });
  }

  requestQuote(body?: { pair?: string; fiat_amount?: string }) {
    return this.request<import('../types.js').QuoteResponse>('POST', '/v1/client/quotes', { body: body ?? {} });
  }

  getLatestQuote() {
    return this.request<import('../types.js').QuoteResponse | null>('GET', '/v1/client/quotes/latest', {
      idempotent: false,
    });
  }

  acceptQuote(quoteId: string, body: { wallet_id?: string; bank_link_id?: string }) {
    return this.request<Record<string, unknown>>('POST', `/v1/client/quotes/${quoteId}/accept`, { body });
  }

  createOrder(quoteId: string) {
    return this.request<import('../types.js').OrderResponse>('POST', '/v1/client/orders', {
      body: { quote_id: quoteId },
    });
  }

  getOrder(orderId: string) {
    return this.request<import('../types.js').OrderResponse>('GET', `/v1/client/orders/${orderId}`, {
      idempotent: false,
    });
  }

  confirmSend(orderId: string, txHash: string) {
    return this.request<import('../types.js').OrderResponse>(
      'POST',
      `/v1/client/orders/${orderId}/confirm-send`,
      { body: { tx_hash: txHash } },
    );
  }

  getPaymentInstructions(orderId: string) {
    return this.request<{
      order_id: string;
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
    }>('GET', `/v1/client/orders/${orderId}/payment-instructions`, { idempotent: false });
  }

  bankPayout(orderId: string, bankLinkId?: string) {
    return this.request<{
      payment_authorisation_id: string;
      provider: string;
      link_token: string | null;
      session_url: string;
      amount: string;
      currency: string;
      status: string;
    }>('POST', `/v1/client/orders/${orderId}/bank-payout`, {
      body: bankLinkId ? { bank_link_id: bankLinkId } : {},
    });
  }

  initiateTransfer(input: {
    source_wallet_id: string;
    destination_wallet_id: string;
    amount: string;
  }) {
    return this.request<import('../types.js').TransferResponse>('POST', '/v1/client/transfers', { body: input });
  }

  getTransferPaymentInstructions(transferId: string) {
    return this.request<{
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
    }>('GET', `/v1/client/transfers/${transferId}/payment-instructions`, { idempotent: false });
  }

  confirmTransfer(transferId: string, txHash: string) {
    return this.request<import('../types.js').TransferResponse>(
      'POST',
      `/v1/client/transfers/${transferId}/confirm`,
      { body: { tx_hash: txHash } },
    );
  }

  getTransfer(transferId: string) {
    return this.request<import('../types.js').TransferResponse>('GET', `/v1/client/transfers/${transferId}`, {
      idempotent: false,
    });
  }

  listAccounts() {
    return this.request<{ accounts: import('../types.js').AccountSummary[] }>(
      'GET',
      '/v1/client/accounts',
      { idempotent: false },
    );
  }

  switchAccount(accountId: string) {
    return this.request<import('../types.js').ClientSession>('POST', '/v1/client/session/account', {
      body: { account_id: accountId },
    });
  }

  listAccountWallets(accountId: string) {
    return this.request<{ wallets: import('../types.js').ClientSession['wallets'] }>(
      'GET',
      `/v1/client/accounts/${accountId}/wallets`,
      { idempotent: false },
    );
  }

  listAccountBankLinks(accountId: string) {
    return this.request<{
      bank_links: Array<{
        id: string;
        provider: string;
        masked_account_number: string | null;
        institution_name: string | null;
        status: string;
      }>;
    }>('GET', `/v1/client/accounts/${accountId}/bank-links`, { idempotent: false });
  }

  exchangePrivyLogin(privyAccessToken: string) {
    return this.request<import('./rails-types.js').PlatformAuthResponse>(
      'POST',
      '/v1/auth/privy/sessions',
      { bearer: privyAccessToken },
    );
  }

  switchPlatformAccountToken(accountId: string) {
    return this.request<import('./rails-types.js').PlatformAuthResponse>(
      'POST',
      `/v1/auth/accounts/${accountId}/sessions`,
      { body: { account_id: accountId } },
    );
  }

  linkSessionPrivy(privyAccessToken: string) {
    return this.request<{ user_id: string; privy_did: string; linked: boolean }>(
      'POST',
      '/v1/client/session/privy-link',
      { body: { privy_access_token: privyAccessToken } },
    );
  }

  synchronizePrivyWallet(accountId: string, chain?: string) {
    return this.request<{ id: string; address: string; chain: string; asset: string; status: string }>(
      'POST',
      `/v1/client/accounts/${accountId}/wallets/privy`,
      { body: chain ? { chain } : {} },
    );
  }

  getSettlementDestination(accountId: string) {
    return this.request<import('./rails-types.js').SettlementDestination>(
      'GET',
      `/v1/client/accounts/${accountId}/settlement-destination`,
      { idempotent: false },
    );
  }

  bindSettlementDestination(
    accountId: string,
    input: {
      on_ramp_mode?: 'straight_through' | 'privy_then_forward';
      destination_address: string;
      destination_memo?: string | null;
    },
  ) {
    return this.request<import('./rails-types.js').SettlementDestination>(
      'POST',
      `/v1/client/accounts/${accountId}/settlement-destination`,
      { body: input },
    );
  }

  listRails(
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
    return this.request<{ rails: import('./rails-types.js').RailOption[]; auto_routed: false }>(
      'GET',
      `/v1/client/accounts/${accountId}/rails?${params.toString()}`,
      { idempotent: false },
    );
  }

  getRailOrder(accountId: string, orderId: string) {
    return this.request<import('./rails-types.js').RailOrder>(
      'GET',
      `/v1/client/accounts/${accountId}/rails/orders/${orderId}`,
      { idempotent: false },
    );
  }

  getAccountVerification(accountId: string) {
    return this.request<import('./rails-types.js').AccountVerification>(
      'GET',
      `/v1/client/accounts/${accountId}/verification`,
      { idempotent: false },
    );
  }

  acceptVerificationTos(accountId: string, input: { email?: string } = {}) {
    return this.request<import('./rails-types.js').AccountVerification>(
      'POST',
      `/v1/client/accounts/${accountId}/verification/tos`,
      { body: input },
    );
  }

  startAccountVerification(accountId: string, input: { email?: string; redirect_uri?: string } = {}) {
    return this.request<import('./rails-types.js').AccountVerification>(
      'POST',
      `/v1/client/accounts/${accountId}/verification`,
      { body: input },
    );
  }

  getCardOnramp(accountId: string) {
    return this.request<import('./rails-types.js').CardOnramp>(
      'GET',
      `/v1/client/accounts/${accountId}/fiat/card-onramp`,
      { idempotent: false },
    );
  }

  ensureDepositAccount(accountId: string, currency = 'USD') {
    return this.request<import('./rails-types.js').DepositAccount>(
      'POST',
      `/v1/client/accounts/${accountId}/fiat/deposit-accounts`,
      { body: { currency } },
    );
  }

  listPayoutAccounts(accountId: string) {
    return this.request<{ payout_accounts: import('./rails-types.js').PayoutAccount[] }>(
      'GET',
      `/v1/client/accounts/${accountId}/fiat/payout-accounts`,
      { idempotent: false },
    );
  }

  registerPayoutAccount(
    accountId: string,
    input: {
      rail: string;
      currency: string;
      country: string;
      account_holder_name: string;
      details: Record<string, string>;
      address: Record<string, string>;
    },
  ) {
    return this.request<import('./rails-types.js').PayoutAccount>(
      'POST',
      `/v1/client/accounts/${accountId}/fiat/payout-accounts`,
      { body: input },
    );
  }

  createPayout(
    accountId: string,
    input: { payout_account_id: string; amount: string; user_token: string; idempotency_key: string },
  ) {
    return this.request<import('./rails-types.js').WalletAction>(
      'POST',
      `/v1/client/accounts/${accountId}/fiat/payouts`,
      { body: input },
    );
  }

  quoteOnramp(
    accountId: string,
    input: {
      fiat_currency: string;
      amount: string;
      method?: string;
      country_code?: string;
      provider?: string;
    },
  ) {
    return this.request<import('./rails-types.js').RailQuote>(
      'POST',
      `/v1/client/accounts/${accountId}/onramp/quote`,
      { body: input },
    );
  }

  createOnrampOrder(
    accountId: string,
    input: {
      quote_id: string;
      idempotency_key: string;
      charge_details?: { phone_number?: string; momo_operator_id?: string; email?: string };
    },
  ) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/onramp/orders`,
      { body: input },
    );
  }

  quoteOfframp(
    accountId: string,
    input: {
      fiat_currency: string;
      amount: string;
      method?: string;
      country_code?: string;
      provider?: string;
    },
  ) {
    return this.request<import('./rails-types.js').RailQuote>(
      'POST',
      `/v1/client/accounts/${accountId}/offramp/quote`,
      { body: input },
    );
  }

  createOfframpOrder(
    accountId: string,
    input: {
      quote_id: string;
      idempotency_key: string;
      payout_method: { account_name: string; account_number: string; code?: string; business_number?: string };
    },
  ) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/offramp/orders`,
      { body: input },
    );
  }

  listHoneycoinBanks(accountId: string, country: string) {
    return this.request<{ banks: Array<{ code: string; name: string }> }>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/honeycoin/banks?country=${encodeURIComponent(country)}`,
      { idempotent: false },
    );
  }

  listHoneycoinOperators(accountId: string, currency: string) {
    return this.request<{ operators: Array<{ id: string; name: string }> }>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/honeycoin/momo-operators?currency=${encodeURIComponent(currency)}`,
      { idempotent: false },
    );
  }

  listHoneycoinUptime(accountId: string, currency: string) {
    return this.request<{ currencies: Array<{ overallStatus?: string }> }>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/honeycoin/uptime?currency=${encodeURIComponent(currency)}`,
      { idempotent: false },
    );
  }

  getAveniaKyc(accountId: string) {
    return this.request<import('./rails-types.js').CorridorKyc>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/avenia/kyc`,
      { idempotent: false },
    );
  }

  startAveniaKyc(accountId: string, redirectUrl?: string) {
    return this.request<import('./rails-types.js').CorridorKyc>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/avenia/kyc`,
      { body: redirectUrl ? { redirect_url: redirectUrl } : {} },
    );
  }

  quoteAvenia(accountId: string, input: { direction: 'onramp' | 'offramp'; amount: string }) {
    return this.request<import('./rails-types.js').RailQuote>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/avenia/quote`,
      { body: input },
    );
  }

  createAveniaOrder(
    accountId: string,
    input: {
      quote_id: string;
      idempotency_key: string;
      pix_key?: string;
      permit?: { r: string; s: string; v: number; nonce: number; deadline: number };
    },
  ) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/avenia/orders`,
      { body: input },
    );
  }

  lookupAveniaPix(accountId: string, pixKey: string) {
    return this.request<{ name: string | null; tax_id: string | null; bank_name: string | null }>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/avenia/pix-info?pix_key=${encodeURIComponent(pixKey)}`,
      { idempotent: false },
    );
  }

  getOnmetaKyc(accountId: string) {
    return this.request<import('./rails-types.js').CorridorKyc>(
      'GET',
      `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`,
      { idempotent: false },
    );
  }

  startOnmetaKyc(accountId: string, input: { email: string; redirect_url?: string }) {
    return this.request<import('./rails-types.js').CorridorKyc>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/kyc`,
      { body: input },
    );
  }

  quoteOnmeta(
    accountId: string,
    input: { direction: 'onramp' | 'offramp'; amount: string; method?: 'INR_UPI' | 'INR_IMPS' },
  ) {
    return this.request<import('./rails-types.js').RailQuote>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/quote`,
      { body: input },
    );
  }

  createOnmetaOrder(
    accountId: string,
    input: {
      quote_id: string;
      idempotency_key: string;
      payment_mode?: 'INR_UPI' | 'INR_IMPS';
      bank_details?: { account_number: string; ifsc: string };
      upi?: { upi_id: string };
    },
  ) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/orders`,
      { body: input },
    );
  }

  submitOnmetaUtr(accountId: string, orderId: string, utr: string) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/orders/${orderId}/utr`,
      { body: { utr } },
    );
  }

  submitOnmetaTxHash(accountId: string, orderId: string, txHash: string) {
    return this.request<import('./rails-types.js').RailOrder>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/orders/${orderId}/tx-hash`,
      { body: { tx_hash: txHash } },
    );
  }

  linkOnmetaBank(accountId: string, input: { account_number: string; ifsc: string }) {
    return this.request<{ status: string }>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/banks`,
      { body: input },
    );
  }

  linkOnmetaUpi(accountId: string, input: { upi_id: string }) {
    return this.request<{ status: string }>(
      'POST',
      `/v1/client/accounts/${accountId}/corridors/onmeta/upi`,
      { body: input },
    );
  }
}
