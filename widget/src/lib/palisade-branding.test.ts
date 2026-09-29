import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_LOCALE,
  DEFAULT_PASSKEY_NAME,
  absoluteBrandingUrl,
  resolvePalisadeBranding,
} from './palisade-branding.js';

describe('palisade-branding', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds absolute URLs from widget-origin paths', () => {
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
    });
    expect(absoluteBrandingUrl('/branding/echo-logo.svg')).toBe(
      'http://127.0.0.1:5173/branding/echo-logo.svg',
    );
    expect(absoluteBrandingUrl('https://cdn.example/logo.svg')).toBe('https://cdn.example/logo.svg');
  });

  it('resolves Rheza defaults for logo, passkey, locale, and create-focused options', () => {
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
    });

    const branding = resolvePalisadeBranding();

    expect(branding.passkeyName).toBe(DEFAULT_PASSKEY_NAME);
    expect(branding.logoAlt).toBe('Rheza');
    expect(branding.logoUrl).toBe('http://127.0.0.1:5173/branding/rheza_wordmark_white.svg');
    expect(branding.iconUrl).toBe('http://127.0.0.1:5173/branding/rheza_app_icon.svg');
    expect(branding.locale).toEqual(DEFAULT_LOCALE);
    expect(branding.isCreateEnabled).toBe(true);
    expect(branding.isConnectEnabled).toBe(true);
    expect(branding.autoconnect).toBe(false);
    expect(branding.locale.en?.home_page?.create_wallet_button).toBe('Create wallet');
    expect(branding.locale.en?.home_page?.connect_wallet_button).toBe('Sign in');
  });

  it('honours explicit overrides over defaults', () => {
    const branding = resolvePalisadeBranding({
      logoUrl: 'https://cdn.example/custom.svg',
      passkeyName: 'Partner Ramp',
      isConnectEnabled: false,
      locale: {
        en: {
          home_page: {
            create_wallet_button: 'Open account',
          },
        },
      },
    });

    expect(branding.logoUrl).toBe('https://cdn.example/custom.svg');
    expect(branding.passkeyName).toBe('Partner Ramp');
    expect(branding.isConnectEnabled).toBe(false);
    expect(branding.isCreateEnabled).toBe(true);
    expect(branding.locale.en?.home_page?.create_wallet_button).toBe('Open account');
  });

  it('rejects non-Latin1 branding strings that would break Palisade btoa', () => {
    expect(() =>
      resolvePalisadeBranding({
        locale: {
          en: {
            home_page: {
              creating_wallet: 'Setting up your wallet…',
            },
          },
        },
      }),
    ).toThrow(/non-Latin1/i);
  });
});
