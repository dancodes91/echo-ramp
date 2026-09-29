/**
 * Echo-controlled Palisade Identity SDK branding.
 *
 * Hosted popup attribution ("Powered by Ripple" on Palisade's own UI) still
 * needs Ripple confirmation — see STATUS. This module covers what we own:
 * logo/icon URLs, passkey name, create/connect toggles, and locale copy that
 * frames the wallet as first-party (create / sign in), not MetaMask-style link.
 */
import type { Locale } from '@palisadeinc/identity-sdk';

export const DEFAULT_PASSKEY_NAME = 'Rheza';
export const DEFAULT_LOGO_ALT = 'Rheza';

/** Public paths served from widget/public (absolute URL resolved at runtime). */
export const DEFAULT_LOGO_PATH = '/branding/rheza_wordmark_white.svg';
export const DEFAULT_ICON_PATH = '/branding/rheza_app_icon.svg';

/**
 * First-party framing for the hosted home page. Returning users "sign in";
 * new users "create" — not "connect an external wallet".
 *
 * Strings must stay Latin1/ASCII: Palisade base64-encodes the config with
 * `btoa(JSON.stringify(...))`, which throws on characters outside Latin1.
 */
export const DEFAULT_LOCALE: Locale = {
  en: {
    home_page: {
      create_wallet_button: 'Create wallet',
      connect_wallet_button: 'Sign in',
      creating_wallet: 'Setting up your wallet...',
    },
  },
};

export interface PalisadeBranding {
  logoUrl?: string;
  iconUrl?: string;
  logoAlt: string;
  passkeyName: string;
  locale: Locale;
  isCreateEnabled: boolean;
  isConnectEnabled: boolean;
  autoconnect: boolean;
}

function envFlag(value: string | undefined, fallback: boolean): boolean {
  if (value == null || value === '') {
    return fallback;
  }
  const normalised = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalised)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalised)) {
    return false;
  }
  return fallback;
}

/** Turn a widget-origin path into an absolute URL Palisade's popup can load. */
export function absoluteBrandingUrl(pathOrUrl: string | undefined): string | undefined {
  if (!pathOrUrl) {
    return undefined;
  }
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  if (typeof window === 'undefined' || !window.location?.origin) {
    return undefined;
  }
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${window.location.origin}${path}`;
}

/** Palisade encodes config with btoa — reject / strip non-Latin1 before shipping. */
export function assertLatin1(value: string, field: string): string {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0xff) {
      throw new Error(
        `Palisade branding ${field} contains non-Latin1 characters (btoa will fail). Use ASCII only.`,
      );
    }
  }
  return value;
}

function latin1Locale(locale: Locale): Locale {
  const walk = (value: unknown, path: string): unknown => {
    if (typeof value === 'string') {
      return assertLatin1(value, path);
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        out[key] = walk(child, `${path}.${key}`);
      }
      return out;
    }
    return value;
  };
  return walk(locale, 'locale') as Locale;
}

/**
 * Resolve branding from explicit options + Vite env, with Echo defaults.
 * Call from the browser so relative logo/icon paths become absolute.
 */
export function resolvePalisadeBranding(
  overrides: Partial<PalisadeBranding> = {},
): PalisadeBranding {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;

  const logoFromEnv = env?.VITE_PALISADE_LOGO_URL;
  const iconFromEnv = env?.VITE_PALISADE_ICON_URL;

  return {
    logoUrl:
      overrides.logoUrl ??
      absoluteBrandingUrl(logoFromEnv || DEFAULT_LOGO_PATH),
    iconUrl:
      overrides.iconUrl ??
      absoluteBrandingUrl(iconFromEnv || DEFAULT_ICON_PATH),
    logoAlt: assertLatin1(
      overrides.logoAlt ?? env?.VITE_PALISADE_LOGO_ALT ?? DEFAULT_LOGO_ALT,
      'logoAlt',
    ),
    passkeyName: assertLatin1(
      overrides.passkeyName ?? env?.VITE_PALISADE_PASSKEY_NAME ?? DEFAULT_PASSKEY_NAME,
      'passkeyName',
    ),
    locale: latin1Locale(overrides.locale ?? DEFAULT_LOCALE),
    // Create-focused defaults: both flows on; locale copy leads with create/sign-in.
    isCreateEnabled: overrides.isCreateEnabled ?? envFlag(env?.VITE_PALISADE_CREATE_ENABLED, true),
    isConnectEnabled:
      overrides.isConnectEnabled ?? envFlag(env?.VITE_PALISADE_CONNECT_ENABLED, true),
    autoconnect: overrides.autoconnect ?? envFlag(env?.VITE_PALISADE_AUTOCONNECT, false),
  };
}
