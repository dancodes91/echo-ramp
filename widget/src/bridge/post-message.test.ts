/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  captureSdkInit,
  emitWidgetEvent,
  isTrustedInit,
  listenForSdkInit,
  resetEventTargetOrigin,
} from './post-message.js';
import { SDK_MESSAGE_PREFIX } from '../types.js';

const parent = 'https://partner.example';

const sessionInit = {
  type: `${SDK_MESSAGE_PREFIX}init` as const,
  clientToken: 'tok',
  apiBaseUrl: 'http://localhost:3000',
  environment: 'sandbox' as const,
  parentOrigin: parent,
  authMode: 'session' as const,
};

describe('isTrustedInit', () => {
  afterEach(() => {
    resetEventTargetOrigin();
  });

  it('accepts a session init from the claimed parent origin', () => {
    expect(isTrustedInit(parent, sessionInit)).toBe(true);
  });

  it('accepts privy mode without a client token', () => {
    expect(
      isTrustedInit(parent, {
        type: `${SDK_MESSAGE_PREFIX}init`,
        apiBaseUrl: 'http://localhost:3000',
        environment: 'sandbox',
        parentOrigin: parent,
        authMode: 'privy',
      }),
    ).toBe(true);
  });

  it('rejects origin mismatch and wildcard parent origins', () => {
    expect(isTrustedInit('https://evil.example', sessionInit)).toBe(false);
    expect(isTrustedInit('*', { ...sessionInit, parentOrigin: '*' })).toBe(false);
    expect(isTrustedInit(parent, { ...sessionInit, parentOrigin: '*' })).toBe(false);
  });

  it('rejects session mode without a client token', () => {
    expect(
      isTrustedInit(parent, {
        type: `${SDK_MESSAGE_PREFIX}init`,
        apiBaseUrl: 'http://localhost:3000',
        environment: 'sandbox',
        parentOrigin: parent,
      }),
    ).toBe(false);
  });
});

describe('emitWidgetEvent', () => {
  afterEach(() => {
    resetEventTargetOrigin();
    vi.restoreAllMocks();
  });

  function mockParent(): ReturnType<typeof vi.fn> {
    const spy = vi.fn();
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: spy },
    });
    return spy;
  }

  it('does not post until a trusted init stores the parent origin', () => {
    const spy = mockParent();
    emitWidgetEvent({ type: 'ready' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('posts events only to the stored parent origin, never *', () => {
    const spy = mockParent();
    const stop = listenForSdkInit(() => undefined);
    window.dispatchEvent(new MessageEvent('message', { origin: parent, data: sessionInit }));
    emitWidgetEvent({ type: 'rail_selected', detail: { provider: 'honeycoin' } });
    stop();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[1]).toBe(parent);
    expect(spy.mock.calls[0]?.[1]).not.toBe('*');
  });
});

describe('listenForSdkInit', () => {
  afterEach(() => {
    resetEventTargetOrigin();
  });

  it('delivers an init that arrived before the subscriber mounted', () => {
    captureSdkInit();
    window.dispatchEvent(new MessageEvent('message', { origin: parent, data: sessionInit }));

    const onInit = vi.fn();
    const stop = listenForSdkInit(onInit);
    stop();

    expect(onInit).toHaveBeenCalledTimes(1);
    expect(onInit.mock.calls[0]?.[0]).toMatchObject({ clientToken: 'tok', parentOrigin: parent });
  });

  it('ignores an untrusted early init', () => {
    captureSdkInit();
    window.dispatchEvent(
      new MessageEvent('message', { origin: 'https://evil.example', data: sessionInit }),
    );

    const onInit = vi.fn();
    const stop = listenForSdkInit(onInit);
    stop();

    expect(onInit).not.toHaveBeenCalled();
  });
});
