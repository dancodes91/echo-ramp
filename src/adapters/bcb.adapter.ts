import { createHmac, timingSafeEqual } from 'node:crypto';

import { config } from '../config/index.js';
import { useBcbLiveHttp, allowsDevBypass } from '../lib/adapter-mode.js';
import {
  AdapterError,
  FiatRailsAdapter,
  NOT_IMPLEMENTED,
  VirtualAccountProvisionInput,
} from './adapter.types.js';

interface BcbTokenCache {
  accessToken: string;
  expiresAt: number;
}

interface BcbVirtualAccount {
  iban?: string;
  currency?: string;
  correlationId?: string;
  status?: string;
}

export class BcbAdapter implements FiatRailsAdapter {
  readonly provider = 'bcb' as const;

  private tokenCache: BcbTokenCache | null = null;

  private async getAccessToken(): Promise<string> {
    if (!config.BCB_CLIENT_ID || !config.BCB_CLIENT_SECRET) {
      throw new AdapterError(NOT_IMPLEMENTED, this.provider, 'missing_credentials');
    }

    if (this.tokenCache && this.tokenCache.expiresAt > Date.now() + 60_000) {
      return this.tokenCache.accessToken;
    }

    const response = await fetch(`${config.BCB_BASE_URL}/v1/auth/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.BCB_CLIENT_ID,
        client_secret: config.BCB_CLIENT_SECRET,
      }),
    });

    if (!response.ok) {
      throw new AdapterError(
        `BCB auth failed: ${response.status}`,
        this.provider,
        'auth_failed',
        response.status,
      );
    }

    const body = (await response.json()) as { access_token: string; expires_in: number };
    this.tokenCache = {
      accessToken: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
    return body.access_token;
  }

  private async listVirtualAccounts(token: string): Promise<BcbVirtualAccount[]> {
    const response = await fetch(
      `${config.BCB_BASE_URL}/v2/accounts/${config.BCB_ACCOUNT_ID}/virtual`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!response.ok) {
      throw new AdapterError(
        `BCB list VA failed: ${response.status}`,
        this.provider,
        'va_list_failed',
        response.status,
      );
    }

    return (await response.json()) as BcbVirtualAccount[];
  }

  async findVirtualAccountByCorrelationId(correlationId: string): Promise<BcbVirtualAccount | null> {
    if (!useBcbLiveHttp()) {
      return null;
    }

    const token = await this.getAccessToken();
    const accounts = await this.listVirtualAccounts(token);
    return accounts.find((a) => a.correlationId === correlationId) ?? null;
  }

  private async pollVirtualAccount(correlationId: string): Promise<BcbVirtualAccount | null> {
    for (let attempt = 0; attempt < config.BCB_VA_POLL_MAX_ATTEMPTS; attempt += 1) {
      const account = await this.findVirtualAccountByCorrelationId(correlationId);
      if (account?.iban) {
        return account;
      }
      await new Promise((resolve) => setTimeout(resolve, config.BCB_VA_POLL_INTERVAL_MS));
    }
    return null;
  }

  async provisionNamedAccount(input: VirtualAccountProvisionInput) {
    if (!useBcbLiveHttp()) {
      const suffix = input.userId.replace(/-/g, '').slice(0, 8).toUpperCase();
      return {
        accountIdentifier: `GB00ECHO${suffix}`,
        currency: input.currency,
        correlationId: input.correlationId,
        status: 'active' as const,
      };
    }

    const token = await this.getAccessToken();
    const response = await fetch(
      `${config.BCB_BASE_URL}/v2/accounts/${config.BCB_ACCOUNT_ID}/virtual`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          correlationId: input.correlationId,
          name: input.name,
          isIndividual: true,
          dateOfBirth: input.dateOfBirth,
          addressLine1: input.addressLine1,
          city: input.city,
          postcode: input.postcode,
          country: input.country,
          nationality: input.nationality,
        }),
      },
    );

    if (response.status === 202) {
      const polled = await this.pollVirtualAccount(input.correlationId);
      if (polled?.iban) {
        return {
          accountIdentifier: polled.iban,
          currency: polled.currency ?? input.currency,
          correlationId: input.correlationId,
          status: 'active' as const,
        };
      }

      return {
        accountIdentifier: '',
        currency: input.currency,
        correlationId: input.correlationId,
        status: 'pending' as const,
      };
    }

    if (!response.ok) {
      throw new AdapterError(
        `BCB VA create failed: ${response.status}`,
        this.provider,
        'va_create_failed',
        response.status,
      );
    }

    const body = (await response.json()) as { iban?: string };
    return {
      accountIdentifier: body.iban ?? '',
      currency: input.currency,
      correlationId: input.correlationId,
      status: (body.iban ? 'active' : 'pending') as 'pending' | 'active',
    };
  }

  async getAccountDetails(accountIdentifier: string) {
    if (!useBcbLiveHttp()) {
      return { accountIdentifier, currency: 'USD', status: 'active' };
    }

    if (!config.BCB_ACCOUNT_ID) {
      throw new AdapterError(NOT_IMPLEMENTED, this.provider, 'missing_account_id');
    }

    const token = await this.getAccessToken();
    const accounts = await this.listVirtualAccounts(token);
    const match = accounts.find((a) => a.iban === accountIdentifier);
    if (!match?.iban) {
      throw new AdapterError('Virtual account not found', this.provider, 'not_found', 404);
    }

    return {
      accountIdentifier: match.iban,
      currency: match.currency ?? 'USD',
      status: 'active',
    };
  }

  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
    if (config.DEV_SKIP_BCB_WEBHOOK_SIG && allowsDevBypass()) {
      return true;
    }

    if (!config.BCB_WEBHOOK_SECRET || !signature) {
      return config.NODE_ENV === 'test';
    }

    const expected = createHmac('sha256', config.BCB_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    try {
      return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
    } catch {
      return false;
    }
  }

  async handleFiatReceiptWebhook(payload: unknown, signature: string | undefined) {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);

    if (!this.verifyWebhookSignature(raw, signature)) {
      throw new AdapterError('Invalid BCB webhook signature', this.provider, 'invalid_signature', 401);
    }

    const body = (typeof payload === 'object' && payload !== null ? payload : JSON.parse(raw)) as {
      transactions?: Array<{
        id: string;
        amount_actual: number;
        currency: string;
        credit: boolean;
        iban: string;
        reference?: string;
        correlationId?: string;
      }>;
    };

    const credit = body.transactions?.find((t) => t.credit);
    if (!credit) {
      throw new AdapterError('No credit transaction in webhook', this.provider, 'no_credit');
    }

    return {
      iban: credit.iban,
      amount: String(credit.amount_actual),
      currency: credit.currency,
      correlationId: credit.correlationId ?? credit.reference,
      transactionId: credit.id,
    };
  }
}

let bcbInstance: BcbAdapter | null = null;

export function getBcbAdapter(): BcbAdapter {
  if (!bcbInstance) {
    bcbInstance = new BcbAdapter();
  }
  return bcbInstance;
}
