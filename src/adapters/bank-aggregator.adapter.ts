import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { config } from '../config/index.js';
import { usePlaidLiveHttp, allowsDevBypass } from '../lib/adapter-mode.js';
import {
  AdapterError,
  BankAggregatorAdapter,
  ExchangePublicTokenResult,
  LinkTokenResult,
  PaymentAuthorizationSession,
} from './adapter.types.js';

const PLAID_BASE_URLS = {
  sandbox: 'https://sandbox.plaid.com',
  production: 'https://production.plaid.com',
} as const;

export class PlaidAdapter implements BankAggregatorAdapter {
  readonly provider = 'plaid_us' as const;

  private get baseUrl(): string {
    return PLAID_BASE_URLS[config.PLAID_ENV];
  }

  private get isLive(): boolean {
    return usePlaidLiveHttp();
  }

  async createLinkToken(userId: string, corridor: string): Promise<LinkTokenResult> {
    if (!this.isLive) {
      return {
        linkToken: `link-sandbox-stub-${createHash('sha256').update(userId).digest('hex').slice(0, 16)}`,
        expiration: new Date(Date.now() + 30 * 60 * 1000),
      };
    }

    const body = {
      client_id: config.PLAID_CLIENT_ID,
      secret: config.PLAID_SECRET,
      client_name: 'Rheza',
      language: 'en',
      country_codes: [corridor === 'US' ? 'US' : 'US'],
      user: { client_user_id: userId },
      products: ['auth', 'transfer'],
    };

    const response = await fetch(`${this.baseUrl}/link/token/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw await this.toAdapterError(response, 'link_token_failed');
    }

    const result = (await response.json()) as { link_token: string; expiration: string };
    return {
      linkToken: result.link_token,
      expiration: new Date(result.expiration),
    };
  }

  async exchangePublicToken(publicToken: string): Promise<ExchangePublicTokenResult> {
    if (!this.isLive) {
      return {
        accessToken: `access-sandbox-stub-${publicToken.slice(-12)}`,
        itemId: `item-stub-${createHash('sha256').update(publicToken).digest('hex').slice(0, 10)}`,
        accounts: [
          {
            id: 'stub-account-001',
            mask: '1234',
            name: 'Checking',
            institutionName: 'Stub Bank',
          },
        ],
      };
    }

    const exchangeResponse = await fetch(`${this.baseUrl}/item/public_token/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.PLAID_CLIENT_ID,
        secret: config.PLAID_SECRET,
        public_token: publicToken,
      }),
    });

    if (!exchangeResponse.ok) {
      throw await this.toAdapterError(exchangeResponse, 'token_exchange_failed');
    }

    const exchange = (await exchangeResponse.json()) as {
      access_token: string;
      item_id: string;
    };

    const accountsResponse = await fetch(`${this.baseUrl}/accounts/get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.PLAID_CLIENT_ID,
        secret: config.PLAID_SECRET,
        access_token: exchange.access_token,
      }),
    });

    if (!accountsResponse.ok) {
      throw await this.toAdapterError(accountsResponse, 'accounts_get_failed');
    }

    const accountsBody = (await accountsResponse.json()) as {
      accounts: Array<{ account_id: string; mask: string | null; name: string | null }>;
      item?: { institution_name?: string };
    };

    return {
      accessToken: exchange.access_token,
      itemId: exchange.item_id,
      accounts: accountsBody.accounts.map((account) => ({
        id: account.account_id,
        mask: account.mask ?? '0000',
        name: account.name ?? 'Account',
        institutionName: accountsBody.item?.institution_name,
      })),
    };
  }

  async createPaymentAuthorization(input: {
    accessToken: string;
    amount: string;
    currency: string;
    reference: string;
  }): Promise<PaymentAuthorizationSession> {
    if (!this.isLive) {
      const paymentIntentId = `payment-stub-${createHash('sha256').update(input.reference).digest('hex').slice(0, 12)}`;
      const linkToken = `transfer-link-stub-${paymentIntentId}`;
      return {
        provider: this.provider,
        sessionUrl: `https://cdn.plaid.com/link/v2/stable/link.html?token=${encodeURIComponent(linkToken)}`,
        paymentIntentId,
        linkToken,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      };
    }

    const authorizationResponse = await fetch(`${this.baseUrl}/transfer/authorization/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.PLAID_CLIENT_ID,
        secret: config.PLAID_SECRET,
        access_token: input.accessToken,
        type: 'debit',
        network: 'ach',
        ach_class: 'ppd',
        amount: input.amount,
        user: {
          legal_name: 'Rheza User',
        },
        idempotency_key: input.reference,
      }),
    });

    if (!authorizationResponse.ok) {
      throw await this.toAdapterError(authorizationResponse, 'transfer_authorization_failed');
    }

    const authorization = (await authorizationResponse.json()) as {
      authorization: { id: string };
    };

    const linkResponse = await fetch(`${this.baseUrl}/link/token/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.PLAID_CLIENT_ID,
        secret: config.PLAID_SECRET,
        client_name: 'Rheza',
        language: 'en',
        country_codes: ['US'],
        user: { client_user_id: input.reference },
        products: ['transfer'],
        transfer: {
          authorization_id: authorization.authorization.id,
        },
      }),
    });

    if (!linkResponse.ok) {
      throw await this.toAdapterError(linkResponse, 'transfer_link_token_failed');
    }

    const linkBody = (await linkResponse.json()) as {
      link_token: string;
      expiration: string;
    };

    return {
      provider: this.provider,
      sessionUrl: `https://cdn.plaid.com/link/v2/stable/link.html?token=${encodeURIComponent(linkBody.link_token)}`,
      paymentIntentId: authorization.authorization.id,
      linkToken: linkBody.link_token,
      expiresAt: new Date(linkBody.expiration),
    };
  }

  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
    if (config.DEV_SKIP_PLAID_WEBHOOK_SIG && allowsDevBypass()) {
      return true;
    }

    if (!config.PLAID_WEBHOOK_VERIFICATION_KEY || !signature) {
      return config.NODE_ENV === 'test';
    }

    const expected = createHmac('sha256', config.PLAID_WEBHOOK_VERIFICATION_KEY)
      .update(rawBody)
      .digest('hex');

    try {
      return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
    } catch {
      return false;
    }
  }

  private async toAdapterError(response: Response, code: string): Promise<AdapterError> {
    let message = `Plaid API error: ${response.status}`;
    try {
      const body = (await response.json()) as { error_message?: string; display_message?: string };
      message = body.error_message ?? body.display_message ?? message;
    } catch {
      // ignore
    }
    return new AdapterError(message, this.provider, code, response.status);
  }
}

let plaidInstance: PlaidAdapter | null = null;

export function getPlaidAdapter(): PlaidAdapter {
  if (!plaidInstance) {
    plaidInstance = new PlaidAdapter();
  }
  return plaidInstance;
}

export function getBankAggregatorAdapter(provider = 'plaid_us'): BankAggregatorAdapter {
  switch (provider) {
    case 'plaid_us':
      return getPlaidAdapter();
    default:
      throw new AdapterError(`Unsupported bank aggregator: ${provider}`, 'bank_aggregator');
  }
}
