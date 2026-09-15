/**
 * Thin, validated HTTP client for the Privy API.
 *
 * Deliberately not the Privy SDK: every response is parsed with an explicit
 * zod schema at this boundary (rule 23), so a change in Privy's payload shape
 * surfaces as a clear validation error here instead of an `undefined` halfway
 * through a payout. Endpoint methods live with the services that use them; this
 * class owns only auth, paths, idempotency, retry classification and errors.
 *
 * Note the path quirk: most endpoints are `/v1/...` but Earn is `/api/v1/...`.
 */
import type { ZodType } from 'zod';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { withProviderGuard } from '../../lib/provider-guard.js';
import { AdapterError } from '../adapter.types.js';
import type { UserAuthorization } from '../contracts/common.js';
import {
  buildAuthorizationSignature,
  type SignableMethod,
} from './privy-signature.js';

const PROVIDER = 'privy';

/**
 * Error codes Privy documents as safe to repeat.
 * `transaction_broadcast_failure` is explicitly documented as not broadcast,
 * so there is no double-spend risk. Everything else is treated as unknown
 * outcome and must never be blindly retried (rule 17).
 */
const RETRYABLE_ERROR_CODES: ReadonlySet<string> = new Set(['transaction_broadcast_failure']);

export type PrivyApiSurface = 'wallet' | 'earn';

export interface PrivyRequestOptions<T> {
  readonly method: 'GET' | SignableMethod;
  /** Path below the surface prefix, e.g. `/wallets/ext_wal_abc`. */
  readonly path: string;
  readonly schema: ZodType<T>;
  readonly surface?: PrivyApiSurface;
  readonly body?: Record<string, unknown>;
  readonly query?: Readonly<Record<string, string | undefined>>;
  /**
   * Idempotency value. Wallet actions use `privy-idempotency-key`. Fiat deposit
   * accounts (billed VBANs) use the HTTP `Idempotency-Key` header Privy
   * documents for `POST …/deposit_accounts/fiat`.
   */
  readonly idempotencyKey?: string;
  readonly idempotencyHeader?: 'privy-idempotency-key' | 'Idempotency-Key';
  /**
   * Set when the app itself owns or co-signs the wallet. User-owned wallets use
   * {@link withUserAuthorization} instead, since only the user can authorise.
   */
  readonly signWithAppAuthorizationKey?: boolean;
}

export interface PrivyErrorDetail {
  readonly status: number;
  readonly code: string | null;
  readonly message: string;
  readonly retryable: boolean;
}

export class PrivyApiError extends AdapterError {
  constructor(readonly detail: PrivyErrorDetail) {
    super(detail.message, PROVIDER, detail.code ?? 'privy_api_error', detail.status);
    this.name = 'PrivyApiError';
  }

  get retryable(): boolean {
    return this.detail.retryable;
  }
}

/**
 * Attach the user's proof of authorisation to a request body.
 *
 * Privy authorises actions on a user-owned wallet against the user's own JWT,
 * which is exactly the property we want: Rheza cannot move a user's funds by
 * itself, because it cannot mint this token.
 */
export function withUserAuthorization(
  body: Record<string, unknown>,
  authorization: UserAuthorization,
): Record<string, unknown> {
  if (!authorization.userToken) {
    throw new AdapterError(
      'Privy requires the user access token to authorise an action on a user-owned wallet',
      PROVIDER,
      'missing_user_authorization',
      403,
    );
  }
  return {
    ...body,
    authorization_context: { user_jwts: [authorization.userToken] },
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export class PrivyClient {
  private readonly baseUrl: string;

  constructor(
    private readonly appId = config.PRIVY_APP_ID,
    private readonly appSecret = config.PRIVY_APP_SECRET,
    private readonly authorizationKey = config.PRIVY_AUTHORIZATION_KEY,
    baseUrl = config.PRIVY_API_BASE_URL,
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private credentials(): { appId: string; appSecret: string } {
    if (!this.appId || !this.appSecret) {
      throw new ConfigurationError('Privy is not configured: PRIVY_APP_ID and PRIVY_APP_SECRET are required');
    }
    return { appId: this.appId, appSecret: this.appSecret };
  }

  /** Full URL, which is also what an authorization signature is computed over. */
  buildUrl(path: string, surface: PrivyApiSurface = 'wallet', query?: PrivyRequestOptions<unknown>['query']): string {
    const prefix = surface === 'earn' ? '/api/v1' : '/v1';
    const normalisedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${prefix}${normalisedPath}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    // Privy signs the URL exactly as sent; a trailing slash breaks the match.
    return url.toString().replace(/\/$/, '');
  }

  async request<T>(options: PrivyRequestOptions<T>): Promise<T> {
    return withProviderGuard(PROVIDER, () => this.dispatch(options));
  }

  private async dispatch<T>(options: PrivyRequestOptions<T>): Promise<T> {
    const { appId, appSecret } = this.credentials();
    const url = this.buildUrl(options.path, options.surface, options.query);

    const privyHeaders: Record<string, string> = { 'privy-app-id': appId };
    if (options.idempotencyKey) {
      const headerName = options.idempotencyHeader ?? 'privy-idempotency-key';
      privyHeaders[headerName] = options.idempotencyKey;
    }

    const headers: Record<string, string> = {
      Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`,
      Accept: 'application/json',
      ...privyHeaders,
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (options.signWithAppAuthorizationKey) {
      if (options.method === 'GET') {
        throw new AdapterError(
          'Privy does not accept authorization signatures on GET requests',
          PROVIDER,
          'invalid_request',
        );
      }
      if (!this.authorizationKey) {
        throw new ConfigurationError(
          'This Privy action requires an app authorization key: PRIVY_AUTHORIZATION_KEY is not set',
        );
      }
      headers['privy-authorization-signature'] = buildAuthorizationSignature({
        method: options.method,
        url,
        body: options.body ?? {},
        privyHeaders,
        authorizationKey: this.authorizationKey,
      });
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch (error) {
      // A transport failure leaves the outcome unknown, so it is not retryable
      // for anything that moves money.
      throw new PrivyApiError({
        status: 0,
        code: 'network_error',
        message: `Privy request failed: ${error instanceof Error ? error.message : 'unknown transport error'}`,
        retryable: false,
      });
    }

    if (!response.ok) {
      throw await this.toApiError(response);
    }

    if (response.status === 204) {
      return options.schema.parse(undefined);
    }

    const payload: unknown = await response.json().catch(() => {
      throw new PrivyApiError({
        status: response.status,
        code: 'invalid_response',
        message: 'Privy returned a non-JSON response',
        retryable: false,
      });
    });

    const parsed = options.schema.safeParse(payload);
    if (!parsed.success) {
      // The payload itself is not logged: it can contain user identity data.
      throw new PrivyApiError({
        status: response.status,
        code: 'schema_mismatch',
        message: `Privy response did not match the expected shape: ${parsed.error.issues
          .map((issue) => `${issue.path.join('.')} ${issue.message}`)
          .join('; ')}`,
        retryable: false,
      });
    }

    return parsed.data;
  }

  private async toApiError(response: Response): Promise<PrivyApiError> {
    let code: string | null = null;
    let message = `Privy API error ${response.status}`;

    try {
      const body = (await response.json()) as {
        error?: string;
        message?: string;
        code?: string;
      };
      code = body.code ?? null;
      message = body.message ?? body.error ?? message;
    } catch {
      // Non-JSON error bodies are common on gateway failures; keep the status.
    }

    return new PrivyApiError({
      status: response.status,
      code,
      message,
      retryable: (code !== null && RETRYABLE_ERROR_CODES.has(code)) || isRetryableStatus(response.status),
    });
  }
}

let instance: PrivyClient | null = null;

export function getPrivyClient(): PrivyClient {
  if (!instance) {
    instance = new PrivyClient();
  }
  return instance;
}

export function resetPrivyClient(): void {
  instance = null;
}
