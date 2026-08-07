// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from 'vitest';

import {
  PAL_AUTH_COOKIE,
  PAL_AUTH_STORAGE_KEY,
  PAL_EVENT_CONNECTED,
  clearPalisadeAuthSession,
  ensurePalisadeAuthCookieForSdk,
  extractConnectedToken,
  installPalisadeAuthCookieBridge,
  isPalisadeAuthToken,
  isPalisadeMessageOrigin,
  readPalisadeAuthCookieSdkStyle,
  readStoredPalisadeToken,
  resolvePalisadeApiBase,
  setPalisadeAuthCookie,
  syncPalisadeSdkSession,
  uninstallPalisadeAuthCookieBridge,
} from './palisade-session.js';

function mockCookieJar(): void {
  const cookieJar: string[] = [];
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: true,
    enumerable: true,
    get() {
      return cookieJar.join('; ');
    },
    set(value: string) {
      const name = value.split('=', 1)[0];
      const rest = value.slice(name.length + 1);
      const cleaned = cookieJar.filter((entry) => !entry.startsWith(`${name}=`));
      const payload = rest.split(';')[0] ?? '';
      if (!payload || /expires=Thu, 01 Jan 1970/i.test(value)) {
        cookieJar.splice(0, cookieJar.length, ...cleaned);
        return;
      }
      cleaned.push(`${name}=${payload}`);
      cookieJar.splice(0, cookieJar.length, ...cleaned);
    },
  });
}

describe('palisade-session', () => {
  afterEach(() => {
    uninstallPalisadeAuthCookieBridge();
    clearPalisadeAuthSession();
    vi.unstubAllGlobals();
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
  });

  it('resolves sandbox API host by default', () => {
    expect(resolvePalisadeApiBase('SANDBOX')).toBe('https://identity.sandbox.palisade.co');
    expect(isPalisadeMessageOrigin('https://identity.sandbox.palisade.co')).toBe(true);
    expect(isPalisadeMessageOrigin('https://evil.example')).toBe(false);
  });

  it('extracts the CONNECTED token from popup postMessage payloads', () => {
    expect(
      extractConnectedToken({
        type: 'EVENT',
        code: PAL_EVENT_CONNECTED,
        token: 'aaa.bbb.ccc==',
      }),
    ).toBe('aaa.bbb.ccc==');

    expect(
      extractConnectedToken({
        type: 'EVENT',
        data: { code: PAL_EVENT_CONNECTED, token: 'sdk.nested.token==' },
      }),
    ).toBe('sdk.nested.token==');

    expect(
      extractConnectedToken({
        type: 'EVENT',
        code: PAL_EVENT_CONNECTED,
        token: 'undefined',
      }),
    ).toBeNull();
  });

  it('rejects poisoned auth token values', () => {
    expect(isPalisadeAuthToken('undefined')).toBe(false);
    expect(isPalisadeAuthToken('null')).toBe(false);
    expect(isPalisadeAuthToken('')).toBe(false);
    expect(isPalisadeAuthToken('eyJ.payload.sig==')).toBe(true);
  });

  it('does not persist SDK deleteCookie(undefined) through the cookie bridge', () => {
    mockCookieJar();
    const token = 'eyJhbGciOiJIUzI1NiJ9.payload.signature==';
    setPalisadeAuthCookie(token);
    installPalisadeAuthCookieBridge();

    // Palisade SDK disconnect → setCookie(name, undefined, -10)
    document.cookie = `${PAL_AUTH_COOKIE}=undefined;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;

    expect(sessionStorage.getItem(PAL_AUTH_STORAGE_KEY)).toBe(token);
    expect(readStoredPalisadeToken()).toBe(token);
  });

  it('clears poisoned sessionStorage values on read', () => {
    sessionStorage.setItem(PAL_AUTH_STORAGE_KEY, 'undefined');
    expect(readStoredPalisadeToken()).toBeNull();
    expect(sessionStorage.getItem(PAL_AUTH_STORAGE_KEY)).toBeNull();
  });

  it('stores JWT cookies in SDK-readable form without truncating at =', () => {
    mockCookieJar();
    const token = 'eyJhbGciOiJIUzI1NiJ9.payload.signature==';

    setPalisadeAuthCookie(token);
    expect(readStoredPalisadeToken()).toBe(token);
    expect(readPalisadeAuthCookieSdkStyle()).toBe(token);
    expect(ensurePalisadeAuthCookieForSdk()).toBe(true);
    expect(document.cookie).toContain(PAL_AUTH_COOKIE);
    expect(sessionStorage.getItem(PAL_AUTH_STORAGE_KEY)).toBe(token);
  });

  it('bridges document.cookie reads when durable cookie writes fail', () => {
    // Simulate blocked cookie writes: setter is a no-op, getter stays empty.
    Object.defineProperty(Document.prototype, 'cookie', {
      configurable: true,
      enumerable: true,
      get() {
        return '';
      },
      set() {
        // blocked
      },
    });

    const token = 'eyJ.bridge.token==';
    sessionStorage.setItem(PAL_AUTH_STORAGE_KEY, token);
    expect(ensurePalisadeAuthCookieForSdk()).toBe(true);
    installPalisadeAuthCookieBridge();
    expect(document.cookie).toContain(`${PAL_AUTH_COOKIE}=${token}`);

    const sdk = { isConnected: false, wallet: null as null };
    expect(
      syncPalisadeSdkSession(
        sdk,
        {
          Address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
          ID: 'w1',
          PublicKey: 'ED00',
          Status: 'ACTIVE',
        },
        { requireToken: true },
      ),
    ).toBe(true);
    expect(sdk.isConnected).toBe(true);
  });
});
