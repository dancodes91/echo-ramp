import { afterEach, describe, expect, it } from 'vitest';

import { N3xtClient } from '../../src/adapters/n3xt/n3xt.client.js';
import { n3xtCreatedSchema, n3xtPaymentSchema } from '../../src/adapters/n3xt/n3xt-map.js';
import { resetCircuitBreakers } from '../../src/lib/circuit-breaker.js';
import { resetProviderRateLimits } from '../../src/lib/provider-rate-limit.js';

function tokenBody() {
  return JSON.stringify({ access_token: 'token-1', expires_in: 3600, token_type: 'bearer' });
}

function response(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

describe('N3xtClient', () => {
  afterEach(() => {
    resetCircuitBreakers();
    resetProviderRateLimits();
  });

  function client(fetchImpl: typeof fetch, now: () => number) {
    return new N3xtClient({
      environment: 'beta',
      now,
      fetchImpl,
      credentials: () => ({ clientId: 'id', clientSecret: 'secret' }),
    });
  }

  it('reuses a token until a minute before it expires', async () => {
    let now = 0;
    let tokens = 0;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('authn.beta.n3xt.io')) {
        tokens += 1;
        return response(200, tokenBody());
      }
      return response(
        200,
        JSON.stringify({
          id: 'pay-1',
          amount: '1.00',
          status: 'completed',
          createdAt: '2026-10-22T00:00:00.000Z',
          updatedAt: '2026-10-22T00:00:00.000Z',
        }),
      );
    };
    const api = client(fetchImpl, () => now);
    await api.request('rheza_a', { method: 'GET', path: '/payments/pay-1', schema: n3xtPaymentSchema });
    now = 3_539_000;
    await api.request('rheza_a', { method: 'GET', path: '/payments/pay-1', schema: n3xtPaymentSchema });
    expect(tokens).toBe(1);
    now = 3_540_000;
    await api.request('rheza_a', { method: 'GET', path: '/payments/pay-1', schema: n3xtPaymentSchema });
    expect(tokens).toBe(2);
  });

  it('retries a GET once after a 401 and never retries a POST', async () => {
    let gets = 0;
    let posts = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('authn.beta.n3xt.io')) {
        return response(200, tokenBody());
      }
      if (init?.method === 'POST') {
        posts += 1;
        return response(500, JSON.stringify({ error: 'unavailable' }));
      }
      gets += 1;
      if (gets === 1) {
        return response(401, JSON.stringify({ error: 'expired' }));
      }
      return response(
        200,
        JSON.stringify({
          id: 'pay-1',
          amount: '1.00',
          status: 'completed',
          createdAt: '2026-10-22T00:00:00.000Z',
          updatedAt: '2026-10-22T00:00:00.000Z',
        }),
      );
    };
    const api = client(fetchImpl, () => 0);
    const payment = await api.request('rheza_a', {
      method: 'GET',
      path: '/payments/pay-1',
      schema: n3xtPaymentSchema,
    });
    expect(payment.id).toBe('pay-1');
    expect(gets).toBe(2);

    resetCircuitBreakers();
    resetProviderRateLimits();
    await expect(
      api.request('rheza_a', {
        method: 'POST',
        path: '/payments/instant',
        schema: n3xtCreatedSchema,
        body: { amount: '1.00' },
      }),
    ).rejects.toMatchObject({ outcome: 'unknown', sent: true });
    expect(posts).toBe(1);
  });
});
