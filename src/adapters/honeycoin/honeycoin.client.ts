/**
 * Honeycoin HTTP client: cached bearer token, two API surfaces, zod at the edge.
 *
 * Auth is `POST /api/b2b/auth/generate-bearer-token` with the API key header
 * and public key in the body. Tokens last until `expiresAt`; we refresh a
 * minute early. Crypto on/off-ramp lives on `crypto.honeycoin.app`.
 *
 * Creates are never retried here. A transport failure after the request left
 * the process has unknown outcome (rule 17).
 */
import type { ZodType } from 'zod';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { withProviderGuard } from '../../lib/provider-guard.js';
import { AdapterError } from '../adapter.types.js';
import { encodeHoneycoinPath, PROVIDER } from './honeycoin-map.js';

export type HoneycoinSurface = 'b2b' | 'crypto';

export interface HoneycoinRequestOptions<T> {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly schema: ZodType<T>;
  readonly surface?: HoneycoinSurface;
  readonly body?: Record<string, unknown>;
  readonly query?: Readonly<Record<string, string | undefined>>;
}

const tokenSchema = z.object({
  success: z.boolean(),
  token: z.string().min(1),
  expiresAt: z.number().int(),
});

const REFRESH_SKEW_MS = 60_000;

export class HoneycoinApiError extends AdapterError {
  constructor(
    message: string,
    readonly retryable: boolean,
    statusCode = 502,
    code = 'honeycoin_api_error',
  ) {
    super(message, PROVIDER, code, statusCode);
    this.name = 'HoneycoinApiError';
  }
}

export class HoneycoinClient {
  private cachedToken: { token: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly apiKey = config.HONEYCOIN_API_KEY,
    private readonly publicKey = config.HONEYCOIN_PUBLIC_KEY,
    private readonly b2bBase = config.HONEYCOIN_API_BASE_URL,
    private readonly cryptoBase = config.HONEYCOIN_CRYPTO_BASE_URL,
  ) {}

  async request<T>(options: HoneycoinRequestOptions<T>): Promise<T> {
    return withProviderGuard(PROVIDER, () =>
      this.send(options, { allowTokenRetry: options.method === 'GET' }),
    );
  }

  clearToken(): void {
    this.cachedToken = null;
  }

  private async send<T>(
    options: HoneycoinRequestOptions<T>,
    flags: { allowTokenRetry: boolean },
  ): Promise<T> {
    const token = await this.bearerToken();
    const url = this.buildUrl(options);
    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (error) {
      throw new HoneycoinApiError(
        `Honeycoin request failed: ${error instanceof Error ? error.message : 'unknown transport error'}`,
        false,
        0,
        'network_error',
      );
    }

    if (response.status === 401 && flags.allowTokenRetry) {
      this.clearToken();
      return this.send(options, { allowTokenRetry: false });
    }

    if (!response.ok) {
      throw await this.toError(response, options.method);
    }

    const payload: unknown = await response.json().catch(() => {
      throw new HoneycoinApiError('Honeycoin returned a non-JSON body', false, 502, 'schema_mismatch');
    });
    return options.schema.parse(payload);
  }

  private credentials(): { apiKey: string; publicKey: string } {
    if (!this.apiKey || !this.publicKey) {
      throw new ConfigurationError(
        'Honeycoin is not configured: HONEYCOIN_API_KEY and HONEYCOIN_PUBLIC_KEY are required',
      );
    }
    return { apiKey: this.apiKey, publicKey: this.publicKey };
  }

  private async bearerToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && this.cachedToken.expiresAtMs - REFRESH_SKEW_MS > now) {
      return this.cachedToken.token;
    }
    const { apiKey, publicKey } = this.credentials();
    const url = `${this.b2bBase.replace(/\/$/, '')}/api/b2b/auth/generate-bearer-token`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({ publicKey }),
      });
    } catch (error) {
      throw new HoneycoinApiError(
        `Honeycoin token request failed: ${error instanceof Error ? error.message : 'unknown transport error'}`,
        true,
        0,
        'token_network_error',
      );
    }
    if (!response.ok) {
      throw new HoneycoinApiError('Honeycoin rejected the bearer-token request', false, response.status, 'token_rejected');
    }
    const parsed = tokenSchema.parse(await response.json());
    this.cachedToken = { token: parsed.token, expiresAtMs: parsed.expiresAt * 1000 };
    return parsed.token;
  }

  private buildUrl(options: HoneycoinRequestOptions<unknown>): string {
    const surface = options.surface ?? 'b2b';
    const base = (surface === 'crypto' ? this.cryptoBase : this.b2bBase).replace(/\/$/, '');
    const prefix = surface === 'crypto' ? '/api/minting' : '/api/b2b';
    const path = options.path.startsWith('/') ? options.path : `/${options.path}`;
    const url = new URL(`${base}${prefix}${path}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  private async toError(response: Response, method: string): Promise<HoneycoinApiError> {
    const body = await response.json().catch(() => null);
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const message =
      typeof record.message === 'string'
        ? record.message
        : `Honeycoin returned ${response.status}`;
    const retryable = method === 'GET' && (response.status === 429 || response.status >= 500);
    return new HoneycoinApiError(message, retryable, response.status);
  }
}

export function honeycoinTransactionPath(id: string): string {
  return `/transactions/${encodeHoneycoinPath(id)}`;
}

let instance: HoneycoinClient | null = null;

export function getHoneycoinClient(): HoneycoinClient {
  if (!instance) {
    instance = new HoneycoinClient();
  }
  return instance;
}

export function resetHoneycoinClient(): void {
  instance = null;
}
