// @vitest-environment happy-dom
import { StrictMode, act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PalisadeWalletProvider,
  palisadeErrorMessage,
  usePalisadeWallet,
} from './usePalisadeWallet.js';
import { PAL_AUTH_STORAGE_KEY } from '../lib/palisade-session.js';

type Handler = (payload?: unknown) => void;

const mocks = vi.hoisted(() => {
  class FakeSdk {
    handlers = new Map<string, Handler>();
    connectCalls = 0;
    submitCalls: string[] = [];

    constructor(public config: { clientId: string }) {
      instances.push(this as FakeSdk);
    }

    on(event: string, callback: Handler) {
      this.handlers.set(event, callback);
    }

    // Mirrors the real SDK: off(event) drops every listener for that event.
    off(event: string) {
      this.handlers.delete(event);
    }

    connect() {
      this.connectCalls += 1;
      // Real SDK opens a hosted window synchronously under the user gesture.
      window.open('about:blank', 'palisade-connect', 'width=480,height=720');
    }

    disconnect() {
      this.emit('disconnected');
    }

    submitTransaction(encoded: string) {
      this.submitCalls.push(encoded);
      return Promise.resolve();
    }

    emit(event: string, payload?: unknown) {
      this.handlers.get(event)?.(payload);
    }
  }

  const instances: FakeSdk[] = [];
  return { FakeSdk, instances };
});

// Deliberately mirrors the published bundle, which exports only this class even
// though its type declarations also promise Environment/ErrorCode/ERROR_INFO.
// Importing any of those as a value breaks the production build.
vi.mock('@palisadeinc/identity-sdk', () => ({
  PalisadeIdentitySDK: mocks.FakeSdk,
}));

const WALLET = {
  Address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
  ID: 'wallet_1',
  PublicKey: 'ED0000',
  Status: 'ACTIVE',
};

const APPROVED = {
  canonicalSignature: 'sig',
  encodedTransaction: 'enc',
  signature: 'sig',
  signedTransaction: 'signed',
  transactionId: 'ABCDEF0123456789TXHASH',
};

interface Harness {
  readonly current: ReturnType<typeof usePalisadeWallet>;
  unmount: () => void;
}

function renderHook(): Harness {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let latest: ReturnType<typeof usePalisadeWallet> | null = null;

  function Probe() {
    latest = usePalisadeWallet();
    return null;
  }

  act(() => {
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(PalisadeWalletProvider, null, createElement(Probe)),
      ),
    );
  });

  return {
    get current() {
      if (!latest) {
        throw new Error('hook did not render');
      }
      return latest;
    },
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function liveSdk() {
  const sdk = mocks.instances.at(-1);
  if (!sdk) {
    throw new Error('SDK was not constructed');
  }
  return sdk;
}

describe('usePalisadeWallet', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mocks.instances.length = 0;
    vi.stubEnv('VITE_PALISADE_CLIENT_ID', 'client_test');
    try {
      sessionStorage.setItem(PAL_AUTH_STORAGE_KEY, 'eyJhbGciOiJIUzI1NiJ9.test.sig==');
    } catch {
      // ignore
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
  });

  it('reports unconfigured without a clientId and never builds an SDK', () => {
    vi.stubEnv('VITE_PALISADE_CLIENT_ID', '');
    const harness = renderHook();

    expect(harness.current.configured).toBe(false);
    expect(harness.current.status).toBe('unconfigured');
    expect(mocks.instances).toHaveLength(0);

    harness.unmount();
  });

  it('connects and exposes the wallet', () => {
    const harness = renderHook();
    expect(harness.current.status).toBe('idle');

    act(() => harness.current.connect());
    expect(harness.current.status).toBe('connecting');
    expect(liveSdk().connectCalls).toBe(1);

    act(() => liveSdk().emit('connected', WALLET));

    expect(harness.current.status).toBe('connected');
    expect(harness.current.wallet?.Address).toBe(WALLET.Address);
    expect(harness.current.wallet?.PublicKey).toBe(WALLET.PublicKey);
    expect(harness.current.error).toBeNull();

    harness.unmount();
  });

  it('keeps listening after StrictMode remounts the effect', () => {
    const harness = renderHook();
    expect(mocks.instances.length).toBeGreaterThan(1);

    act(() => liveSdk().emit('connected', WALLET));
    expect(harness.current.status).toBe('connected');

    harness.unmount();
    expect(liveSdk().handlers.size).toBe(0);
  });

  it('maps provider errors to actionable copy', () => {
    const harness = renderHook();

    act(() =>
      liveSdk().emit('error', {
        code: 'PAL.ERROR.006',
        description: 'Unauthorized',
        level: 'SERVICE',
        title: 'Unauthorized',
      }),
    );

    expect(harness.current.status).toBe('error');
    expect(harness.current.error).toContain('did not authorise this site');

    harness.unmount();
  });

  it('retains the error message when the SDK disconnects after failing', () => {
    const harness = renderHook();

    act(() =>
      liveSdk().emit('error', {
        code: 'PAL.ERROR.106',
        description: 'JWT is not authenticated',
        level: 'SDK',
        title: 'JWT Not Authenticated',
      }),
    );
    act(() => liveSdk().emit('disconnected'));

    expect(harness.current.status).toBe('error');
    expect(harness.current.error).toContain('expired');
    expect(harness.current.wallet).toBeNull();

    harness.unmount();
  });

  it('tracks create intent while the popup is open', () => {
    const harness = renderHook();

    act(() => harness.current.connect('create'));
    expect(harness.current.status).toBe('connecting');
    expect(harness.current.intent).toBe('create');

    act(() => liveSdk().emit('connected', WALLET));
    expect(harness.current.status).toBe('connected');
    expect(harness.current.intent).toBe('create');

    harness.unmount();
  });

  it('disconnects to the disconnected status and clears the wallet', () => {
    const harness = renderHook();

    act(() => harness.current.connect('connect'));
    act(() => liveSdk().emit('connected', WALLET));
    expect(harness.current.status).toBe('connected');

    act(() => harness.current.disconnect());
    expect(harness.current.status).toBe('disconnected');
    expect(harness.current.wallet).toBeNull();
    expect(harness.current.intent).toBeNull();

    harness.unmount();
  });

  it('returns to disconnected on a clean SDK disconnect', () => {
    const harness = renderHook();

    act(() => liveSdk().emit('connected', WALLET));
    act(() => liveSdk().emit('disconnected'));

    expect(harness.current.status).toBe('disconnected');
    expect(harness.current.wallet).toBeNull();
    expect(harness.current.error).toBeNull();

    harness.unmount();
  });

  it('detects that cookies are writable in a first-party context', () => {
    const harness = renderHook();
    expect(harness.current.cookiesBlocked).toBe(false);
    harness.unmount();
  });

  it('stays quiet while connecting, then errors only after a long timeout', () => {
    vi.useFakeTimers();
    const harness = renderHook();

    act(() => harness.current.connect());
    expect(harness.current.status).toBe('connecting');

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(harness.current.status).toBe('connecting');
    expect(harness.current.error).toBeNull();

    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    expect(harness.current.status).toBe('error');
    expect(harness.current.error).toMatch(/No response from the wallet window/i);

    harness.unmount();
    vi.useRealTimers();
  });

  it('reports when window.open is blocked during connect', () => {
    const harness = renderHook();
    const originalOpen = window.open;
    window.open = (() => null) as typeof window.open;

    try {
      act(() => harness.current.connect());

      expect(harness.current.status).toBe('error');
      expect(harness.current.error).toMatch(/blocked/i);
      expect(liveSdk().connectCalls).toBe(1);
    } finally {
      window.open = originalOpen;
    }

    harness.unmount();
  });

  it('resolves submitEncodedTransaction on transaction-approved', async () => {
    const harness = renderHook();
    act(() => liveSdk().emit('connected', WALLET));

    // Simulate SDK leaving isConnected=false after a failed getWallet (103 path).
    (liveSdk() as { isConnected?: boolean }).isConnected = false;

    let result: typeof APPROVED | null = null;
    let pending!: Promise<typeof APPROVED>;
    act(() => {
      pending = harness.current.submitEncodedTransaction('signing-payload-hex');
    });
    expect(harness.current.status).toBe('submitting');
    expect(liveSdk().submitCalls).toEqual(['signing-payload-hex']);
    expect((liveSdk() as { isConnected?: boolean }).isConnected).toBe(true);

    act(() => liveSdk().emit('transaction-approved', APPROVED));
    result = await pending;

    expect(result.transactionId).toBe(APPROVED.transactionId);
    expect(harness.current.status).toBe('connected');

    harness.unmount();
  });

  it('rejects submitEncodedTransaction when the SDK errors during approval', async () => {
    const harness = renderHook();
    act(() => liveSdk().emit('connected', WALLET));

    let pending!: Promise<unknown>;
    act(() => {
      pending = harness.current.submitEncodedTransaction('payload');
    });
    expect(harness.current.status).toBe('submitting');

    act(() =>
      liveSdk().emit('error', {
        code: 'PAL.ERROR.102',
        description: 'No auth token set',
        level: 'SDK',
        title: 'No Auth Token',
      }),
    );

    await expect(pending).rejects.toThrow(/PAL\.ERROR\.102/);
    expect(harness.current.status).toBe('error');
    expect(harness.current.error).toMatch(/session expired|Sign in again|auth/i);

    harness.unmount();
  });

  it('rejects submitEncodedTransaction on transaction-rejected', async () => {
    const harness = renderHook();
    act(() => liveSdk().emit('connected', WALLET));

    let pending!: Promise<unknown>;
    act(() => {
      pending = harness.current.submitEncodedTransaction('payload');
    });
    act(() => liveSdk().emit('transaction-rejected'));

    await expect(pending).rejects.toThrow(/rejected/i);
    harness.unmount();
  });

  it('rejects submitEncodedTransaction on transaction-failed', async () => {
    const harness = renderHook();
    act(() => liveSdk().emit('connected', WALLET));

    let pending!: Promise<unknown>;
    act(() => {
      pending = harness.current.submitEncodedTransaction('payload');
    });
    act(() =>
      liveSdk().emit('transaction-failed', {
        reasons: ['tecUNFUNDED_PAYMENT'],
        transactionId: 'tx1',
        transactionStatus: 'tecUNFUNDED_PAYMENT',
      }),
    );

    await expect(pending).rejects.toThrow(/tecUNFUNDED_PAYMENT/);
    harness.unmount();
  });
});

describe('palisadeErrorMessage', () => {
  it('explains wallet-info failures after connect', () => {
    expect(palisadeErrorMessage({ code: 'PAL.ERROR.103', description: 'Unable to get wallet information' })).toMatch(
      /Sign in again|XRPL address/i,
    );
  });

  it('explains ledger payment failures with testnet RLUSD guidance', () => {
    expect(
      palisadeErrorMessage({
        code: 'PAL.ERROR.022',
        description: 'The transaction has failed. Please try again or contact Palisade support.',
      }),
    ).toMatch(/tryrlusd\.com/i);
  });

  it('explains an unsupported browser', () => {
    expect(palisadeErrorMessage({ code: 'PAL.ERROR.003', description: 'nope' })).toContain(
      'cannot create a passkey wallet',
    );
  });

  it('falls back to the provider description', () => {
    expect(palisadeErrorMessage({ code: 'PAL.ERROR.999', description: 'Something specific' })).toBe(
      'Something specific',
    );
  });

  it('has a generic fallback when no description is supplied', () => {
    expect(palisadeErrorMessage({ code: 'PAL.ERROR.999' })).toContain('Could not connect');
  });
});
