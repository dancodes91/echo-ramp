/**
 * Recover Palisade wallet details when the SDK's post-connect getWallet fails.
 *
 * The Identity SDK stores `PAL.auth` via document.cookie and later reads it with
 * decodeURIComponent(document.cookie). We also keep a sessionStorage copy because
 * iframe cookie writes are unreliable — submitTransaction still needs the cookie.
 *
 * Important: SDK disconnect() calls setCookie(name, undefined), which writes the
 * literal string "undefined". The cookie bridge must never persist that, or
 * later /connection/wallets calls 401 with Bearer undefined.
 */
import type { Wallet } from '@palisadeinc/identity-sdk';

import { palisadePublicEnv } from './env';

export const PAL_AUTH_COOKIE = 'PAL.auth';
export const PAL_AUTH_STORAGE_KEY = 'echo.pal.auth';

export const PALISADE_HOSTS = {
  DEVELOPMENT: 'https://identity.development.palisade.co',
  SANDBOX: 'https://identity.sandbox.palisade.co',
  PRODUCTION: 'https://identity.palisade.co',
} as const;

export type PalisadeHostEnv = keyof typeof PALISADE_HOSTS;

/** Palisade popup → opener event for a successful connect. */
export const PAL_EVENT_CONNECTED = 'PAL.EVENT.001';

export function resolvePalisadeApiBase(
  environment: string | undefined = palisadePublicEnv('VITE_PALISADE_ENVIRONMENT'),
): string {
  const key = (environment ?? 'SANDBOX').toUpperCase() as PalisadeHostEnv;
  return PALISADE_HOSTS[key] ?? PALISADE_HOSTS.SANDBOX;
}

export function isPalisadeMessageOrigin(origin: string): boolean {
  return Object.values(PALISADE_HOSTS).includes(origin as (typeof PALISADE_HOSTS)[PalisadeHostEnv]);
}

/** Reject empty values and the literal "undefined" written by SDK deleteCookie. */
export function isPalisadeAuthToken(token: unknown): token is string {
  if (typeof token !== 'string') {
    return false;
  }
  const trimmed = token.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') {
    return false;
  }
  // Palisade session tokens are JWTs (three non-empty segments).
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

function tryDecodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(PAL_AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function persistTokenToSession(token: string): void {
  if (!isPalisadeAuthToken(token)) {
    return;
  }
  try {
    sessionStorage.setItem(PAL_AUTH_STORAGE_KEY, token.trim());
  } catch {
    // sessionStorage may be blocked in strict embeds.
  }
}

/**
 * Mirror Palisade SDK setCookie — raw JWT (may contain '='). Do not URI-encode:
 * the SDK reads via decodeURIComponent(document.cookie) and Bearer-auth uses that value.
 */
export function setPalisadeAuthCookie(token: string, expiryDays = 7): void {
  if (!isPalisadeAuthToken(token)) {
    return;
  }
  const expires = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `${PAL_AUTH_COOKIE}=${token.trim()};expires=${expires};path=/`;
  persistTokenToSession(token);
}

/**
 * Read PAL.auth the same way the SDK's getCookieValue does (without throwing when
 * other cookies contain invalid % sequences).
 */
export function readPalisadeAuthCookieSdkStyle(): string | null {
  const prefix = `${PAL_AUTH_COOKIE}=`;
  try {
    const decoded = decodeURIComponent(document.cookie);
    for (const part of decoded.split(';')) {
      let entry = part;
      while (entry.charAt(0) === ' ') {
        entry = entry.substring(1);
      }
      if (entry.indexOf(prefix) === 0) {
        const value = entry.substring(prefix.length);
        return isPalisadeAuthToken(value) ? value : null;
      }
    }
  } catch {
    // Fall through to a safer per-cookie parse.
  }

  try {
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) {
        continue;
      }
      const raw = tryDecodeCookieValue(trimmed.slice(prefix.length));
      return isPalisadeAuthToken(raw) ? raw : null;
    }
  } catch {
    // ignore
  }
  return null;
}

export function readStoredPalisadeToken(): string | null {
  try {
    const fromStorage = sessionStorage.getItem(PAL_AUTH_STORAGE_KEY);
    if (isPalisadeAuthToken(fromStorage)) {
      return fromStorage.trim();
    }
    if (fromStorage) {
      // Poisoned value from an older bridge / SDK deleteCookie — drop it.
      clearStoredToken();
    }
  } catch {
    // ignore
  }
  return readPalisadeAuthCookieSdkStyle();
}

/**
 * Ensure the SDK can read PAL.auth before submitTransaction.
 * Returns true when we have a token and either a real cookie or a cookie bridge
 * can supply it (iframe embeds often block durable cookie writes).
 */
export function ensurePalisadeAuthCookieForSdk(): boolean {
  const token = readStoredPalisadeToken();
  if (!token) {
    return false;
  }
  setPalisadeAuthCookie(token);
  if (readPalisadeAuthCookieSdkStyle()) {
    return true;
  }
  // Cookie write did not stick — bridge document.cookie reads for the SDK.
  installPalisadeAuthCookieBridge();
  return Boolean(readStoredPalisadeToken());
}

/**
 * Patch document.cookie so Palisade's getCookieValue sees PAL.auth from
 * sessionStorage when the browser blocks third-party/iframe cookie writes.
 * Keep installed from connect until disconnect/reset.
 */
let cookieBridgeUninstall: (() => void) | null = null;

export function installPalisadeAuthCookieBridge(): () => void {
  const token = readStoredPalisadeToken();
  if (!token) {
    return () => {};
  }

  // Already patched — refresh is a no-op; token is read live from sessionStorage.
  if (cookieBridgeUninstall) {
    return cookieBridgeUninstall;
  }

  const proto = Document.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'cookie');
  if (!descriptor?.get || !descriptor?.set) {
    return () => {};
  }

  const originalGet = descriptor.get;
  const originalSet = descriptor.set;

  const withInjectedAuth = (cookieStr: string): string => {
    const latest = readStoredPalisadeToken();
    if (!latest) {
      return cookieStr;
    }
    const prefix = `${PAL_AUTH_COOKIE}=`;
    const parts = cookieStr
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && !part.startsWith(prefix));
    parts.push(`${prefix}${latest}`);
    return parts.join('; ');
  };

  Object.defineProperty(proto, 'cookie', {
    configurable: true,
    enumerable: descriptor.enumerable,
    get() {
      return withInjectedAuth(originalGet.call(this) || '');
    },
    set(value: string) {
      originalSet.call(this, value);
      if (typeof value !== 'string' || !value.startsWith(`${PAL_AUTH_COOKIE}=`)) {
        return;
      }
      const raw = tryDecodeCookieValue(value.slice(PAL_AUTH_COOKIE.length + 1).split(';')[0] ?? '');
      // SDK deleteCookie → setCookie(name, undefined) writes "PAL.auth=undefined".
      // Never persist that (causes Bearer undefined → 401). Keep our sessionStorage
      // copy until clearPalisadeAuthSession() on explicit user disconnect/reset.
      if (!isPalisadeAuthToken(raw)) {
        return;
      }
      persistTokenToSession(raw);
    },
  });

  cookieBridgeUninstall = () => {
    Object.defineProperty(proto, 'cookie', descriptor);
    cookieBridgeUninstall = null;
  };
  return cookieBridgeUninstall;
}

export function uninstallPalisadeAuthCookieBridge(): void {
  if (cookieBridgeUninstall) {
    cookieBridgeUninstall();
  }
}

export function clearPalisadeAuthSession(): void {
  uninstallPalisadeAuthCookieBridge();
  clearStoredToken();
  try {
    document.cookie = `${PAL_AUTH_COOKIE}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
  } catch {
    // ignore
  }
}

export function extractConnectedToken(data: unknown): string | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const root = data as Record<string, unknown>;

  const pick = (token: unknown): string | null =>
    isPalisadeAuthToken(token) ? token.trim() : null;

  // Flat: { type: 'EVENT', code: 'PAL.EVENT.001', token } — what the SDK reads.
  if (root.type === 'EVENT' && root.code === PAL_EVENT_CONNECTED) {
    const flat = pick(root.token);
    if (flat) {
      return flat;
    }
  }

  // Nested: { type: 'EVENT', data: { code, token } }
  const inner = root.data;
  if (inner && typeof inner === 'object') {
    const nested = inner as Record<string, unknown>;
    if (nested.code === PAL_EVENT_CONNECTED) {
      const fromNested = pick(nested.token);
      if (fromNested) {
        return fromNested;
      }
    }
  }

  // { code, token } only
  if (root.code === PAL_EVENT_CONNECTED) {
    return pick(root.token);
  }

  return null;
}

function resolveRequestOrigin(): string {
  const fromEnv = palisadePublicEnv('VITE_PALISADE_ORIGIN')?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '');
  }
  return window.location.origin;
}

export async function fetchPalisadeWallet(input: {
  token: string;
  clientId: string;
  environment?: string;
  origin?: string;
}): Promise<Wallet> {
  if (!isPalisadeAuthToken(input.token)) {
    throw new Error('Palisade wallet lookup failed: missing or invalid auth token');
  }

  const base = resolvePalisadeApiBase(input.environment);
  const origin = input.origin ?? resolveRequestOrigin();
  const response = await fetch(`${base}/api/v1/connection/wallets`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${input.token.trim()}`,
      'X-Client-ID': input.clientId,
      'X-Origin': origin,
    },
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        `Palisade wallet lookup failed (401). Token rejected for clientId/origin ${origin}. ` +
          `Confirm VITE_PALISADE_CLIENT_ID is allowlisted for this exact origin (127.0.0.1 vs localhost matter).`,
      );
    }
    throw new Error(`Palisade wallet lookup failed (${response.status})`);
  }

  return (await response.json()) as Wallet;
}

/**
 * Capture CONNECTED tokens from the Palisade popup and re-store PAL.auth so the
 * SDK's getWallet / submitTransaction path can authorize.
 *
 * Uses the capture phase so we install the cookie bridge *before* the SDK's own
 * CONNECTED handler calls getWallet (otherwise PAL.ERROR.103 is common in iframes).
 */
export function installPalisadeTokenCapture(options?: {
  clientId?: string;
  onWallet?: (wallet: Wallet) => void;
  onFailure?: (error: Error) => void;
}): () => void {
  const onMessage = (event: MessageEvent) => {
    if (!isPalisadeMessageOrigin(event.origin)) {
      return;
    }
    const token = extractConnectedToken(event.data);
    if (!token) {
      return;
    }
    setPalisadeAuthCookie(token);
    installPalisadeAuthCookieBridge();

    const clientId = options?.clientId ?? palisadePublicEnv('VITE_PALISADE_CLIENT_ID') ?? '';
    if (!clientId || !options?.onWallet) {
      return;
    }

    void fetchPalisadeWallet({ token, clientId })
      .then((wallet) => options.onWallet?.(wallet))
      .catch((err: unknown) => {
        options.onFailure?.(err instanceof Error ? err : new Error(String(err)));
      });
  };

  window.addEventListener('message', onMessage, true);
  return () => window.removeEventListener('message', onMessage, true);
}

/** After PAL.ERROR.103 / 106, wait briefly for the popup token then reload the wallet. */
export async function recoverPalisadeWallet(
  clientId: string,
  options?: { waitMs?: number },
): Promise<Wallet | null> {
  const waitMs = options?.waitMs ?? 2500;
  const started = Date.now();
  let token = readStoredPalisadeToken();
  while (!token && Date.now() - started < waitMs) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    token = readStoredPalisadeToken();
  }
  if (!token) {
    return null;
  }
  setPalisadeAuthCookie(token);
  installPalisadeAuthCookieBridge();
  try {
    return await fetchPalisadeWallet({ token, clientId });
  } catch {
    return null;
  }
}

/**
 * The SDK only flips `isConnected` after its own getWallet succeeds. When we
 * recover the wallet ourselves, React has a wallet but submitTransaction still
 * throws PAL.ERROR.101. Mirror session onto the singleton and refresh PAL.auth.
 */
export function syncPalisadeSdkSession(
  sdk: object,
  wallet: Wallet,
  options?: { requireToken?: boolean },
): boolean {
  const token = readStoredPalisadeToken();
  if (!token) {
    if (options?.requireToken) {
      return false;
    }
  } else {
    setPalisadeAuthCookie(token);
    installPalisadeAuthCookieBridge();
    ensurePalisadeAuthCookieForSdk();
  }
  const target = sdk as { isConnected?: boolean; wallet?: Wallet | null };
  target.isConnected = true;
  target.wallet = wallet;
  return true;
}
