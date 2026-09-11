/**
 * Avenia HTTP client: per-request RSA-SHA256 signatures, zod at the edge.
 *
 * Auth is `X-API-Key` + `X-API-Timestamp` + `X-API-Signature`, where the
 * signature is PKCS#1 v1.5 RSA-SHA256 over `timestamp + METHOD + URI + body`.
 * The URI includes the query string. Creates are never retried here (rule 17).
 */
import { createPrivateKey, createSign, constants as cryptoConstants } from 'node:crypto';
import type { ZodType } from 'zod';
import { z } from 'zod';

import { config } from '../../config/index.js';
import { ConfigurationError } from '../../errors/configuration.error.js';
import { withProviderGuard } from '../../lib/provider-guard.js';
import { AdapterError } from '../adapter.types.js';
import { encodeAveniaPath, normalisePem, PROVIDER } from './avenia-map.js';

export interface AveniaRequestOptions<T> {
  readonly method: 'GET' | 'POST' | 'PATCH';
  readonly path: string;
  readonly schema: ZodType<T>;
  readonly body?: Record<string, unknown>;
  readonly query?: Readonly<Record<string, string | undefined>>;
  /** Public endpoints such as `/v2/public-key` are unsigned. */
  readonly unsigned?: boolean;
}

const publicKeySchema = z.object({
  publicKey: z.string().min(1),
});

const PUBLIC_KEY_TTL_MS = 60 * 60 * 1000;

export class AveniaApiError extends AdapterError {
  constructor(
    message: string,
    readonly retryable: boolean,
    statusCode = 502,
    code = 'avenia_api_error',
  ) {
    super(message, PROVIDER, code, statusCode);
    this.name = 'AveniaApiError';
  }
}

export class AveniaClient {
  private cachedPublicKey: { pem: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly apiKey = config.AVENIA_API_KEY,
    private readonly privateKeyPem = config.AVENIA_API_PRIVATE_KEY,
    private readonly baseUrl = config.AVENIA_API_BASE_URL,
  ) {}

  async request<T>(options: AveniaRequestOptions<T>): Promise<T> {
    return withProviderGuard(PROVIDER, () => this.dispatch(options));
  }

  private async dispatch<T>(options: AveniaRequestOptions<T>): Promise<T> {
    const { url, uri } = this.buildUrl(options);
    const bodyText = options.body ? JSON.stringify(options.body) : '';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    };
    if (!options.unsigned) {
      Object.assign(headers, this.signedHeaders(options.method, uri, bodyText));
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers,
        ...(options.body ? { body: bodyText } : {}),
      });
    } catch (error) {
      throw new AveniaApiError(
        `Avenia request failed: ${error instanceof Error ? error.message : 'unknown transport error'}`,
        options.method === 'GET',
        0,
        'network_error',
      );
    }

    if (!response.ok) {
      throw await this.toError(response, options.method);
    }

    if (response.status === 204) {
      return options.schema.parse({});
    }

    const payload: unknown = await response.json().catch(() => {
      throw new AveniaApiError('Avenia returned a non-JSON body', false, 502, 'schema_mismatch');
    });
    return options.schema.parse(payload);
  }

  async publicKeyPem(): Promise<string> {
    const now = Date.now();
    if (this.cachedPublicKey && this.cachedPublicKey.expiresAtMs > now) {
      return this.cachedPublicKey.pem;
    }
    const raw = await this.request({
      method: 'GET',
      path: '/v2/public-key',
      schema: publicKeySchema,
      unsigned: true,
    });
    this.cachedPublicKey = { pem: normalisePem(raw.publicKey), expiresAtMs: now + PUBLIC_KEY_TTL_MS };
    return this.cachedPublicKey.pem;
  }

  clearPublicKey(): void {
    this.cachedPublicKey = null;
  }

  private credentials(): { apiKey: string; privateKeyPem: string } {
    if (!this.apiKey || !this.privateKeyPem) {
      throw new ConfigurationError(
        'Avenia is not configured: AVENIA_API_KEY and AVENIA_API_PRIVATE_KEY are required',
      );
    }
    return { apiKey: this.apiKey, privateKeyPem: this.privateKeyPem };
  }

  private signedHeaders(method: string, uri: string, body: string): Record<string, string> {
    const { apiKey, privateKeyPem } = this.credentials();
    const timestamp = String(Date.now());
    const stringToSign = `${timestamp}${method}${uri}${body}`;
    const key = createPrivateKey(normalisePem(privateKeyPem));
    const signer = createSign('SHA256');
    signer.update(stringToSign);
    signer.end();
    const signature = signer.sign({
      key,
      padding: cryptoConstants.RSA_PKCS1_PADDING,
    });
    return {
      'X-API-Key': apiKey,
      'X-API-Timestamp': timestamp,
      'X-API-Signature': signature.toString('base64'),
    };
  }

  private buildUrl(options: AveniaRequestOptions<unknown>): { url: string; uri: string } {
    const path = options.path.startsWith('/') ? options.path : `/${options.path}`;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value !== '') {
        params.set(key, value);
      }
    }
    const query = params.toString();
    const uri = query ? `${path}?${query}` : path;
    const base = this.baseUrl.replace(/\/$/, '');
    return { url: `${base}${uri}`, uri };
  }

  private async toError(response: Response, method: string): Promise<AveniaApiError> {
    const body = await response.json().catch(() => null);
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const message =
      typeof record.error === 'string'
        ? record.error
        : typeof record.message === 'string'
          ? record.message
          : `Avenia returned ${response.status}`;
    const retryable = method === 'GET' && (response.status === 429 || response.status >= 500);
    return new AveniaApiError(message, retryable, response.status);
  }
}

export function aveniaTicketPath(id: string): string {
  return `/v2/account/tickets/${encodeAveniaPath(id)}`;
}

export function aveniaKycAttemptPath(id: string): string {
  return `/v2/kyc/attempts/${encodeAveniaPath(id)}`;
}

let instance: AveniaClient | null = null;

export function getAveniaClient(): AveniaClient {
  if (!instance) {
    instance = new AveniaClient();
  }
  return instance;
}

export function resetAveniaClient(): void {
  instance = null;
}
