import { afterEach, describe, expect, it, vi } from 'vitest';

const quote = {
  pair: 'USD/USDC',
  direction: 'on_ramp' as const,
  fiatAmount: '100.00',
  corridor: 'us',
};

describe('Lydiam routing outside stub', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('refuses a quote and an order when the rail is not connected', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.resetModules();

    const { RoutingAdapterFactory } = await import('../../src/adapters/routing.adapter.js');
    RoutingAdapterFactory.reset();
    const routing = RoutingAdapterFactory.getAdapter();

    await expect(routing.requestQuote(quote)).rejects.toMatchObject({ code: 'provider_unavailable' });
    await expect(
      routing.submitOrder({
        quoteId: 'q',
        sessionId: 's',
        direction: 'on_ramp',
        fiatAmount: '100.00',
        cryptoAmount: '100.00',
      }),
    ).rejects.toMatchObject({ code: 'provider_unavailable' });
  });

  it('keeps the stub quote in stub mode', async () => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
    vi.resetModules();

    const { RoutingAdapterFactory } = await import('../../src/adapters/routing.adapter.js');
    RoutingAdapterFactory.reset();
    const quoted = await RoutingAdapterFactory.getAdapter().requestQuote(quote);

    expect(quoted.deskRate).toBe('1.0000');
  });
});
