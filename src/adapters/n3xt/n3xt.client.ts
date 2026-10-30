/**
 * N3XT HTTP client. One cached token per credential alias, refreshed a minute
 * early. A GET that comes back 401 is retried once. A POST is never retried.
 */
import type { ZodType } from 'zod';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { withProviderGuard } from '../../lib/provider-guard.js';
import { AdapterError } from '../adapter.types.js';
import { n3xtEnvironment, type N3xtEnvironmentName } from './n3xt-environments.js';

const PROVIDER = 'n3xt';
const REFRESH_SKEW_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
  token_type: z.string().optional(),
});

export interface N3xtCredential {
  readonly clientId: string;
  readonly clientSecret: string;
}

export class N3xtApiError extends AdapterError {
  constructor(
    message: string,
    /** `rejected` means N3XT refused or we never sent. `unknown` means the create may have landed. */
    readonly outcome: 'rejected' | 'unknown',
    /** True once the payment request itself left the process. Token fetches do not count. */
    readonly sent: boolean,
    statusCode = 502,
  ) {
    super(message, PROVIDER, 'n3xt_api_error', statusCode);
    this.name = 'N3xtApiError';
  }
}

export interface N3xtRequest<T> {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  readonly path: string;
  readonly schema?: ZodType<T>;
  readonly query?: Readonly<Record<string, string | undefined>>;
  readonly body?: unknown;
  readonly allowEmpty?: boolean;
}

export class N3xtClient {
  private readonly tokens = new Map<string, { token: string; expiresAtMs: number }>();

  constructor(
    private readonly options: {
      environment?: N3xtEnvironmentName;
      credentials?: (alias: string) => N3xtCredential;
      fetchImpl?: typeof fetch;
      now?: () => number;
    } = {},
  ) {}

  async request<T>(alias: string, options: N3xtRequest<T>): Promise<T> {
    return withProviderGuard(PROVIDER, () => this.send(alias, options, false));
  }

  clearToken(alias: string): void {
    this.tokens.delete(alias);
  }

  private environment(): N3xtEnvironmentName {
    const name = this.options.environment ?? config.N3XT_ENVIRONMENT;
    if (!name) {
      throw new ConfigurationError('N3XT_ENVIRONMENT is not set');
    }
    return name;
  }

  private credentials(alias: string): N3xtCredential {
    if (this.options.credentials) {
      return this.options.credentials(alias);
    }
    const set = config.N3XT_CREDENTIAL_SETS[alias];
    if (!set) {
      throw new ConfigurationError(`N3XT credential alias ${alias} is not configured`, {
        alias,
      });
    }
    return set;
  }

  private async send<T>(alias: string, options: N3xtRequest<T>, tokenRetried: boolean): Promise<T> {
    const token = await this.bearerToken(alias);
    const url = this.buildUrl(options.path, options.query);
    const sent = options.method !== 'GET';
    let response: Response;
    try {
      response = await this.fetch()(url, {
        method: options.method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new N3xtApiError(
        'N3XT did not answer',
        sent ? 'unknown' : 'rejected',
        sent,
        502,
      );
    }

    if (response.status === 401 && options.method === 'GET' && !tokenRetried) {
      this.tokens.delete(alias);
      return this.send(alias, options, true);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new N3xtApiError(
        safeErrorMessage(text, response.status),
        response.status >= 500 ? 'unknown' : 'rejected',
        sent,
        response.status,
      );
    }

    if (text.length === 0) {
      if (options.allowEmpty || !options.schema) {
        return undefined as T;
      }
      throw new N3xtApiError('N3XT returned an empty body', 'unknown', sent, 502);
    }

    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new N3xtApiError('N3XT returned invalid JSON', 'unknown', sent, 502);
    }

    if (!options.schema) {
      return json as T;
    }
    const parsed = options.schema.safeParse(json);
    if (!parsed.success) {
      throw new N3xtApiError('N3XT returned an unexpected payload', 'unknown', sent, 502);
    }
    return parsed.data;
  }

  private async bearerToken(alias: string): Promise<string> {
    const cached = this.tokens.get(alias);
    const now = this.options.now?.() ?? Date.now();
    if (cached && cached.expiresAtMs - REFRESH_SKEW_MS > now) {
      return cached.token;
    }
    const credential = this.credentials(alias);
    const env = n3xtEnvironment(this.environment());
    let response: Response;
    try {
      response = await this.fetch()(env.tokenUrl, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: credential.clientId,
          client_secret: credential.clientSecret,
          grant_type: 'client_credentials',
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new N3xtApiError('N3XT token request did not answer', 'rejected', false, 502);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new N3xtApiError('N3XT refused the token request', 'rejected', false, response.status);
    }
    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new N3xtApiError('N3XT token response was not JSON', 'rejected', false, 502);
    }
    const parsed = tokenSchema.safeParse(json);
    if (!parsed.success) {
      throw new N3xtApiError('N3XT token response was missing an access token', 'rejected', false, 502);
    }
    const expiresInMs = (parsed.data.expires_in ?? 3600) * 1000;
    this.tokens.set(alias, {
      token: parsed.data.access_token,
      expiresAtMs: now + expiresInMs,
    });
    return parsed.data.access_token;
  }

  private buildUrl(path: string, query: N3xtRequest<unknown>['query']): string {
    const base = n3xtEnvironment(this.environment()).apiBaseUrl;
    const url = new URL(path, `${base}/`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, value);
        }
      }
    }
    return url.toString();
  }

  private fetch(): typeof fetch {
    return this.options.fetchImpl ?? fetch;
  }
}

function safeErrorMessage(body: string, status: number): string {
  try {
    const json = JSON.parse(body) as { error?: unknown };
    if (typeof json.error === 'string' && json.error.length > 0 && json.error.length <= 200) {
      if (!/token|secret|key|authorization/i.test(json.error)) {
        return json.error;
      }
    }
  } catch {
    // Fall through to the status.
  }
  return `N3XT returned ${status}`;
}

export const n3xtClient = new N3xtClient();
