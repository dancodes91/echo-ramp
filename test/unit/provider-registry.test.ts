import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assertProviderConfigured,
  getProviderDescriptor,
  hasCredentials,
  listProviders,
  missingCredentials,
  providerHasCapability,
  requireProviderDescriptor,
} from '../../src/adapters/registry.js';
import { ConfigurationError } from '../../src/errors/configuration.error.js';
import { ProviderCapability } from '../../src/types/index.js';

describe('provider registry', () => {
  it('describes every provider exactly once', () => {
    const ids = listProviders().map((descriptor) => descriptor.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('privy');
    expect(ids).toContain('honeycoin');
    expect(ids).toContain('avenia');
    expect(ids).toContain('onmeta');
  });

  it('gives Privy the full financial capability set', () => {
    const privy = requireProviderDescriptor('privy');
    for (const capability of [
      ProviderCapability.Wallet,
      ProviderCapability.Kyc,
      ProviderCapability.FiatIn,
      ProviderCapability.FiatOut,
      ProviderCapability.BankAccount,
      ProviderCapability.Swap,
      ProviderCapability.Earn,
    ]) {
      expect(privy.capabilities).toContain(capability);
    }
  });

  it('records that Honeycoin does not verify end users', () => {
    // Its API onboards Echo as a merchant only, so African corridors need
    // verification from another provider.
    expect(requireProviderDescriptor('honeycoin').ownsEndUserKyc).toBe(false);
    expect(providerHasCapability('honeycoin', ProviderCapability.Kyc)).toBe(false);
    expect(requireProviderDescriptor('avenia').ownsEndUserKyc).toBe(true);
    expect(requireProviderDescriptor('onmeta').ownsEndUserKyc).toBe(true);
  });

  it('marks a live corridor catalogue instead of hardcoding a stale one', () => {
    const honeycoin = requireProviderDescriptor('honeycoin');
    expect(honeycoin.catalogSource).toBe('live');
    expect(honeycoin.fiatCurrencies).toHaveLength(0);

    const onmeta = requireProviderDescriptor('onmeta');
    expect(onmeta.catalogSource).toBe('static');
    expect(onmeta.fiatCurrencies).toEqual(['INR']);
  });

  it('returns null for an unknown provider and throws when one is required', () => {
    expect(getProviderDescriptor('stripe')).toBeNull();
    expect(() => requireProviderDescriptor('stripe')).toThrow(ConfigurationError);
  });

  it('reports missing credentials by name and never by value', () => {
    const missing = missingCredentials('privy');
    expect(missing).toEqual(['PRIVY_APP_ID', 'PRIVY_APP_SECRET', 'PRIVY_VERIFICATION_KEY']);
    expect(hasCredentials('privy')).toBe(false);

    try {
      assertProviderConfigured('privy');
      expect.unreachable('expected a ConfigurationError');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as ConfigurationError).message).toContain('PRIVY_APP_ID');
      expect((error as ConfigurationError).message).not.toContain('secret-value');
    }
  });
});

describe('provider enablement', () => {
  // Each case needs a fresh config snapshot from its own stubbed environment.
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('treats an unlisted provider as switched off', async () => {
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');

    const registry = await import('../../src/adapters/registry.js');
    expect(registry.isProviderEnabled('privy')).toBe(true);
    expect(registry.isProviderEnabled('honeycoin')).toBe(false);
    expect(registry.enabledProviders().map((provider) => provider.id)).toEqual(['privy']);
  });

  it('offers only enabled providers for a capability', async () => {
    vi.stubEnv('ENABLED_PROVIDERS', 'privy,onmeta');

    const registry = await import('../../src/adapters/registry.js');
    const { ProviderCapability: Capability } = await import('../../src/types/index.js');
    const ids = registry
      .providersWithCapability(Capability.FiatIn)
      .map((provider) => provider.id);
    expect(ids).toEqual(['privy', 'onmeta']);
    expect(registry.providersWithCapability(Capability.Earn).map((p) => p.id)).toEqual(['privy']);
  });

  it('sees credentials once they are present', async () => {
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');

    const registry = await import('../../src/adapters/registry.js');
    expect(registry.missingCredentials('privy')).toHaveLength(0);
    expect(registry.hasCredentials('privy')).toBe(true);
    expect(() => registry.assertProviderConfigured('privy')).not.toThrow();
  });
});

describe('adapter mode credential gating', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('stubs in stub mode even when a provider is enabled', async () => {
    vi.stubEnv('ADAPTER_MODE', 'stub');
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');

    const { usePrivyLiveHttp } = await import('../../src/lib/adapter-mode.js');
    expect(usePrivyLiveHttp()).toBe(false);
  });

  it('refuses to fall back to a stub for an enabled provider with no keys', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');

    const { usePrivyLiveHttp } = await import('../../src/lib/adapter-mode.js');
    // Resolved from the same module graph: resetModules gives each test its
    // own copy of the error class.
    const { ConfigurationError: FreshConfigurationError } = await import(
      '../../src/errors/configuration.error.js'
    );
    expect(() => usePrivyLiveHttp()).toThrow(FreshConfigurationError);
  });

  it('leaves a provider nobody enabled switched off', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('ENABLED_PROVIDERS', '');

    const { usePrivyLiveHttp } = await import('../../src/lib/adapter-mode.js');
    expect(usePrivyLiveHttp()).toBe(false);
  });

  it('calls the real API once credentials are present', async () => {
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('ENABLED_PROVIDERS', 'privy');
    vi.stubEnv('PRIVY_APP_ID', 'app-id');
    vi.stubEnv('PRIVY_APP_SECRET', 'app-secret');
    vi.stubEnv('PRIVY_VERIFICATION_KEY', 'verification-key');

    const { usePrivyLiveHttp } = await import('../../src/lib/adapter-mode.js');
    expect(usePrivyLiveHttp()).toBe(true);
  });

  it('refuses HMAC skip outside stub even when NODE_ENV is development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    const { allowsDevBypass, isHardenedAdapterMode } = await import('../../src/lib/adapter-mode.js');
    expect(isHardenedAdapterMode()).toBe(true);
    expect(allowsDevBypass()).toBe(false);
  });
});
