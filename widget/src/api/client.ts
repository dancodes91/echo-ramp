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

export class ApiClient {
  constructor(private readonly config: ApiClientConfig) {}

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; idempotent?: boolean } = {},
  ): Promise<T> {
    const token = this.config.getToken();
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
      headers['Idempotency-Key'] = crypto.randomUUID();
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
}
