// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import { canPersistCookie } from './browser-capabilities.js';

describe('canPersistCookie', () => {
  let restore: (() => void) | null = null;

  function stubCookie(descriptor: Pick<PropertyDescriptor, 'get' | 'set'>) {
    const own = Object.getOwnPropertyDescriptor(document, 'cookie');
    Object.defineProperty(document, 'cookie', { configurable: true, ...descriptor });
    restore = () => {
      if (own) {
        Object.defineProperty(document, 'cookie', own);
      } else {
        Reflect.deleteProperty(document, 'cookie');
      }
    };
  }

  afterEach(() => {
    restore?.();
    restore = null;
  });

  it('is true when the browser stores the probe', () => {
    expect(canPersistCookie()).toBe(true);
  });

  it('is false when writes are silently dropped, as in a blocked third-party frame', () => {
    stubCookie({ get: () => '', set: () => undefined });

    expect(canPersistCookie()).toBe(false);
  });

  it('is false when cookie access throws', () => {
    stubCookie({
      get: () => {
        throw new Error('blocked');
      },
      set: () => {
        throw new Error('blocked');
      },
    });

    expect(canPersistCookie()).toBe(false);
  });
});
