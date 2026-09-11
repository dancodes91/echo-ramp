/**
 * OnMeta HTTP client: trusted-issuance login, per-email JWT cache, zod at the
 * edge. Login is signed with HMAC-SHA256(secret, apiKey + ":" + timestamp).
 *
 * Access tokens last 15 minutes. Creates, UTR posts and tx-hash posts are
 * never retried here (rule 17).
 */
import { createHmac } from 'node:crypto';
import type { ZodType } from 'zod';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { withProviderGuard } from '../../lib/provider-guard.js';
import { AdapterError } from '../adapter.types.js';
import { PROVIDER } from './onmeta-map.js';

export interface OnmetaRequestOptions<T> {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly schema: ZodType<T>;
  readonly body?: Record<string, unknown>;
  readonly email?: string;
  /** Login and public catalogues do not send a user JWT. */
  readonly anonymous?: boolean;
  /** Signed trusted-issuance headers. Only login uses this. */
  readonly signed?: boolean;
}

const loginSchema = z.object({
  success: z.boolean(),
  data: z.object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1).optional(),
  }),
});

const refreshSchema = z.object({
  success: z.boolean(),
  data: z.object({
    accessToken: z.string().min(1),
  }),
});

const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_SKEW_MS = 60_000;

interface CachedSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAtMs: number;
}

export class OnmetaApiError extends AdapterError {
  constructor(
    message: string,
    readonly retryable: boolean,
    statusCode = 502,
    code = 'onmeta_api_error',
  ) {
    super(message, PROVIDER, code, statusCode);
    this.name = 'OnmetaApiError';
  }
}

export class OnmetaClient {
  private readonly sessions = new Map<string, CachedSession>();

  constructor(
    private readonly apiKey = config.ONMETA_API_KEY,
    private readonly apiSecret = config.ONMETA_API_SECRET,
    private readonly baseUrl = config.ONMETA_API_BASE_URL,
  ) {}

  async request<T>(options: OnmetaRequestOptions<T>): Promise<T> {
    return withProviderGuard(PROVIDER, () =>
      this.send(options, { allowTokenRetry: options.method === 'GET' && !options.signed }),
    );
  }

  async login(email: string): Promise<string> {
    const normalised = email.trim().toLowerCase();
    const raw = await withProviderGuard(PROVIDER, () =>
      this.send(
        {
          method: 'POST',
          path: '/v1/users/login',
          body: { email: normalised },
          schema: loginSchema,
          signed: true,
          anonymous: true,
        },
        { allowTokenRetry: false },
      ),
    );
    this.sessions.set(normalised, {
      accessToken: raw.data.accessToken,
      refreshToken: raw.data.refreshToken ?? null,
      expiresAtMs: Date.now() + ACCESS_TTL_MS,
    });
    return raw.data.accessToken;
  }

  clearSession(email?: string): void {
    if (email) {
      this.sessions.delete(email.trim().toLowerCase());
      return;
    }
    this.sessions.clear();
  }

  private async send<T>(
    options: OnmetaRequestOptions<T>,
    flags: { allowTokenRetry: boolean },
  ): Promise<T> {
    const url = `${this.baseUrl.replace(/\/$/, '')}${options.path}`;
    const bodyText = options.body ? JSON.stringify(options.body) : '';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'x-api-key': this.requireApiKey(),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    };
    if (options.signed) {
      Object.assign(headers, this.trustedIssuanceHeaders());
    } else if (!options.anonymous) {
      headers.Authorization = `Bearer ${await this.accessToken(options.email)}`;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers,
        ...(options.body ? { body: bodyText } : {}),
      });
    } catch (error) {
      throw new OnmetaApiError(
        `OnMeta request failed: ${error instanceof Error ? error.message : 'unknown transport error'}`,
        options.method === 'GET',
        0,
        'network_error',
      );
    }

    if (response.status === 401 && flags.allowTokenRetry && options.email) {
      this.clearSession(options.email);
      return this.send(options, { allowTokenRetry: false });
    }

    if (!response.ok) {
      throw await this.toError(response, options.method);
    }

    const payload: unknown = await response.json().catch(() => {
      throw new OnmetaApiError('OnMeta returned a non-JSON body', false, 502, 'schema_mismatch');
    });
    return options.schema.parse(payload);
  }

  private async accessToken(email?: string): Promise<string> {
    if (!email) {
      throw new AdapterError('OnMeta user endpoints require the subject email', PROVIDER, 'email_required', 422);
    }
    const key = email.trim().toLowerCase();
    const cached = this.sessions.get(key);
    if (cached && cached.expiresAtMs - REFRESH_SKEW_MS > Date.now()) {
      return cached.accessToken;
    }
    if (cached?.refreshToken) {
      try {
        const refreshed = await this.refresh(cached.refreshToken);
        this.sessions.set(key, {
          accessToken: refreshed,
          refreshToken: cached.refreshToken,
          expiresAtMs: Date.now() + ACCESS_TTL_MS,
        });
        return refreshed;
      } catch {
        this.clearSession(key);
      }
    }
    return this.login(key);
  }

  private async refresh(refreshToken: string): Promise<string> {
    return withProviderGuard(PROVIDER, async () => {
      const url = `${this.baseUrl.replace(/\/$/, '')}/v1/users/refresh-token`;
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-api-key': this.requireApiKey(),
          Authorization: `Bearer ${refreshToken}`,
        },
      });
      if (!response.ok) {
        throw await this.toError(response, 'GET');
      }
      const raw = refreshSchema.parse(await response.json());
      return raw.data.accessToken;
    });
  }

  private trustedIssuanceHeaders(): Record<string, string> {
    const { apiKey, apiSecret } = this.credentials();
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac('sha256', apiSecret).update(`${apiKey}:${timestamp}`).digest('hex');
    return {
      'x-timestamp': timestamp,
      'x-signature': signature,
    };
  }

  private requireApiKey(): string {
    return this.credentials().apiKey;
  }

  private credentials(): { apiKey: string; apiSecret: string } {
    if (!this.apiKey || !this.apiSecret) {
      throw new ConfigurationError(
        'OnMeta is not configured: ONMETA_API_KEY and ONMETA_API_SECRET are required',
      );
    }
    return { apiKey: this.apiKey, apiSecret: this.apiSecret };
  }

  private async toError(response: Response, method: string): Promise<OnmetaApiError> {
    const text = await response.text().catch(() => '');
    let message = `OnMeta ${method} failed with ${response.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      message = parsed.error?.message || parsed.message || message;
    } catch {
      if (text) {
        message = text.slice(0, 200);
      }
    }
    const retryable = method === 'GET' && (response.status === 429 || response.status >= 500);
    return new OnmetaApiError(message, retryable, response.status);
  }
}

let instance: OnmetaClient | null = null;

export function getOnmetaClient(): OnmetaClient {
  if (!instance) {
    instance = new OnmetaClient();
  }
  return instance;
}

export function resetOnmetaClient(): void {
  instance = null;
}
