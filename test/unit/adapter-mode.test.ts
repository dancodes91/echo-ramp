import { afterEach, describe, expect, it, vi } from 'vitest';

describe('adapter-mode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uses stub mode by default in test', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ADAPTER_MODE', 'stub');

    const { isStubMode, useLydiamLiveHttp } = await import('../../src/lib/adapter-mode.js');
    expect(isStubMode()).toBe(true);
    expect(useLydiamLiveHttp()).toBe(false);
  });

  it('enables Lydiam live HTTP in sandbox when creds present', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ADAPTER_MODE', 'sandbox');
    vi.stubEnv('LYDIAM_API_BASE_URL', 'https://sandbox.lydiam.example');
    vi.stubEnv('LYDIAM_API_KEY', 'test-key');

    const { useLydiamLiveHttp } = await import('../../src/lib/adapter-mode.js');
    expect(useLydiamLiveHttp()).toBe(true);
  });
});
