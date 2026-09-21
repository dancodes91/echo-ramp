import { createHmac, timingSafeEqual } from 'node:crypto';

import { config } from '../../config/index.js';
import { allowsDevBypass } from '../../lib/adapter-mode.js';
import { AdapterError } from '../adapter.types.js';
import type {
  LydiamBusinessPack,
  LydiamComplianceSubmissionResponse,
  LydiamCryptoDepositRequest,
  LydiamIndividualPack,
  LydiamOrderRequest,
  LydiamOrderResponse,
  LydiamOrderStatusResponse,
  LydiamQuoteRequest,
  LydiamQuoteResponse,
} from './lydiam-api.types.js';

export class LydiamHttpClient {
  private readonly baseUrl: string;

  constructor(baseUrl?: string, private readonly apiKey?: string) {
    this.baseUrl = (baseUrl ?? config.LYDIAM_API_BASE_URL ?? '').replace(/\/$/, '');
    this.apiKey = apiKey ?? config.LYDIAM_API_KEY;
  }

  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
    if (!config.LYDIAM_WEBHOOK_SECRET || !signature) {
      return config.NODE_ENV === 'test' || (config.DEV_SKIP_LYDIAM_WEBHOOK_SIG && allowsDevBypass());
    }

    const expected = createHmac('sha256', config.LYDIAM_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    try {
      return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
    } catch {
      return false;
    }
  }

  async submitCompliancePack(
    pack: LydiamIndividualPack | LydiamBusinessPack,
  ): Promise<LydiamComplianceSubmissionResponse> {
    return this.request('POST', '/v1/compliance/packs', pack);
  }

  async getComplianceSubmission(submissionId: string): Promise<LydiamComplianceSubmissionResponse> {
    return this.request('GET', `/v1/compliance/submissions/${encodeURIComponent(submissionId)}`);
  }

  async requestQuote(input: LydiamQuoteRequest): Promise<LydiamQuoteResponse> {
    return this.request('POST', '/v1/ramp/quotes', input);
  }

  async submitOrder(input: LydiamOrderRequest): Promise<LydiamOrderResponse> {
    return this.request('POST', '/v1/ramp/orders', input);
  }

  async getOrderStatus(providerOrderId: string): Promise<LydiamOrderStatusResponse> {
    return this.request('GET', `/v1/ramp/orders/${encodeURIComponent(providerOrderId)}`);
  }

  async reportCryptoDeposit(
    providerOrderId: string,
    input: LydiamCryptoDepositRequest,
  ): Promise<void> {
    await this.request(
      'POST',
      `/v1/ramp/orders/${encodeURIComponent(providerOrderId)}/crypto-deposits`,
      input,
    );
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.baseUrl || !this.apiKey) {
      throw new AdapterError(
        'Lydiam API credentials not configured',
        'lydiam',
        'missing_credentials',
        503,
      );
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if (!response.ok) {
      let message = `Lydiam API error: ${response.status}`;
      try {
        const errBody = (await response.json()) as { message?: string; error?: string };
        message = errBody.message ?? errBody.error ?? message;
      } catch {
        // ignore parse errors
      }
      throw new AdapterError(message, 'lydiam', 'api_error', response.status);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }
}

let clientInstance: LydiamHttpClient | null = null;

export function getLydiamHttpClient(): LydiamHttpClient {
  if (!clientInstance) {
    clientInstance = new LydiamHttpClient();
  }
  return clientInstance;
}

export function resetLydiamHttpClient(): void {
  clientInstance = null;
}
