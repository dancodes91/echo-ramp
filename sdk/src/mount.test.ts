import { describe, expect, it } from 'vitest';

import {
  IFRAME_ALLOW,
  IFRAME_SANDBOX,
  assertMountOptions,
  buildInitMessage,
  isInboundFromWidget,
  isWidgetEventMessage,
  resolveApiBaseUrl,
  resolveAuthMode,
  resolveWidgetBaseUrl,
} from './post-message.js';
import { SDK_MESSAGE_PREFIX } from './types.js';

describe('sdk url resolution', () => {
  it('resolves sandbox defaults', () => {
    expect(resolveApiBaseUrl('sandbox')).toBe('http://localhost:3000');
    expect(resolveWidgetBaseUrl('sandbox')).toBe('http://localhost:5173');
  });

  it('strips trailing slashes from overrides', () => {
    expect(resolveApiBaseUrl('sandbox', 'http://api.test/')).toBe('http://api.test');
  });
});

describe('mount options', () => {
  it('defaults authMode to session', () => {
    expect(resolveAuthMode({})).toBe('session');
  });

  it('requires clientToken in session mode', () => {
    expect(() => assertMountOptions({ environment: 'sandbox' })).toThrow(/clientToken is required/);
  });

  it('allows privy mode without a clientToken', () => {
    expect(() => assertMountOptions({ environment: 'sandbox', authMode: 'privy' })).not.toThrow();
  });

  it('builds an init message with the host origin and never a wildcard', () => {
    const message = buildInitMessage(
      {
        clientToken: 'tok_1',
        environment: 'sandbox',
        direction: 'on_ramp',
        amount: '250.00',
        currency: 'USD',
      },
      'http://localhost:3000',
      'https://partner.example',
    );
    expect(message.type).toBe(`${SDK_MESSAGE_PREFIX}init`);
    expect(message.authMode).toBe('session');
    expect(message.clientToken).toBe('tok_1');
    expect(message.parentOrigin).toBe('https://partner.example');
    expect(message.parentOrigin).not.toBe('*');
    expect(message.direction).toBe('on_ramp');
    expect(message.amount).toBe('250.00');
    expect(message.settlement).toBeUndefined();
  });

  it('forwards a host settlement destination on init', () => {
    const message = buildInitMessage(
      {
        clientToken: 'tok_1',
        environment: 'sandbox',
        settlement: {
          onRampMode: 'straight_through',
          destinationAddress: '0x2222222222222222222222222222222222222222',
        },
      },
      'http://localhost:3000',
      'https://partner.example',
    );
    expect(message.settlement?.destinationAddress).toBe(
      '0x2222222222222222222222222222222222222222',
    );
    expect(message.settlement?.onRampMode).toBe('straight_through');
  });

  it('omits clientToken from privy-mode init', () => {
    const message = buildInitMessage(
      { environment: 'sandbox', authMode: 'privy' },
      'http://localhost:3000',
      'https://app.echo.im',
    );
    expect(message.authMode).toBe('privy');
    expect(message.clientToken).toBeUndefined();
    expect(message.parentOrigin).toBe('https://app.echo.im');
  });
});

describe('inbound widget events', () => {
  it('accepts a well-formed event envelope', () => {
    expect(
      isWidgetEventMessage({
        type: `${SDK_MESSAGE_PREFIX}event`,
        event: { type: 'ready', sessionId: 's1' },
      }),
    ).toBe(true);
  });

  it('rejects events missing a type', () => {
    expect(isWidgetEventMessage({ type: `${SDK_MESSAGE_PREFIX}event`, event: {} })).toBe(false);
    expect(isWidgetEventMessage({ type: 'other', event: { type: 'ready' } })).toBe(false);
    expect(isWidgetEventMessage(null)).toBe(false);
  });

  it('drops inbound events whose origin is not the widget', () => {
    const iframeWindow = {} as Window;
    expect(
      isInboundFromWidget(
        { origin: 'https://evil.example', source: iframeWindow },
        'https://cdn.echo.im',
        iframeWindow,
      ),
    ).toBe(false);
    expect(
      isInboundFromWidget(
        { origin: 'https://cdn.echo.im', source: iframeWindow },
        'https://cdn.echo.im',
        iframeWindow,
      ),
    ).toBe(true);
  });
});

describe('iframe flags', () => {
  it('allows passkeys, clipboard, payment, and KYC popups', () => {
    expect(IFRAME_ALLOW).toContain('publickey-credentials-get');
    expect(IFRAME_ALLOW).toContain('payment');
    expect(IFRAME_SANDBOX).toContain('allow-popups');
  });
});
