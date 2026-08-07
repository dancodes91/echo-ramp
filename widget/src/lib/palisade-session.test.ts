// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from 'vitest';

import {
  PAL_EVENT_CONNECTED,
  extractConnectedToken,
  isPalisadeMessageOrigin,
  resolvePalisadeApiBase,
  setPalisadeAuthCookie,
  readStoredPalisadeToken,
} from './palisade-session.js';

describe('palisade-session', () => {
  afterEach(() => {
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
  });

  it('stores and reads JWT cookies without truncating at =', () => {
    const token = 'eyJhbGciOiJIUzI1NiJ9.payload.signature==';
    // happy-dom / jsdom document.cookie is limited; assert our encode round-trip
    // via sessionStorage fallback which we always write.
    const cookieJar: string[] = [];
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => cookieJar.join('; '),
      set: (value: string) => {
        const name = value.split('=', 1)[0];
        const rest = value.slice(name.length + 1);
        const cleaned = cookieJar.filter((entry) => !entry.startsWith(`${name}=`));
        cleaned.push(`${name}=${rest.split(';')[0]}`);
        cookieJar.splice(0, cookieJar.length, ...cleaned);
      },
    });

    setPalisadeAuthCookie(token);
    expect(readStoredPalisadeToken()).toBe(token);
    expect(document.cookie).toContain(encodeURIComponent(token).slice(0, 20));
  });
});
