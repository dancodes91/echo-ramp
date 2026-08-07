/**
 * Recover Palisade wallet details when the SDK's post-connect getWallet fails.
 *
 * The Identity SDK sets `PAL.auth` via document.cookie without encoding. JWT
 * values often contain `=`; browsers truncate the cookie at that character, so
 * the follow-up /wallets call runs with a bad/missing token and emits
 * PAL.ERROR.103 ("Unable to get wallet information").
 *
 * We listen for the same CONNECTED postMessage, re-store the token safely, and
 * fetch wallets ourselves.
 */
import type { Wallet } from '@palisadeinc/identity-sdk';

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
  environment: string | undefined = import.meta.env.VITE_PALISADE_ENVIRONMENT,
): string {
  const key = (environment ?? 'SANDBOX').toUpperCase() as PalisadeHostEnv;
  return PALISADE_HOSTS[key] ?? PALISADE_HOSTS.SANDBOX;
}

export function isPalisadeMessageOrigin(origin: string): boolean {
  return Object.values(PALISADE_HOSTS).includes(origin as (typeof PALISADE_HOSTS)[PalisadeHostEnv]);
}

/** Write PAL.auth so JWT padding / special chars survive document.cookie. */
export function setPalisadeAuthCookie(token: string, expiryDays = 7): void {
  const expires = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `${PAL_AUTH_COOKIE}=${encodeURIComponent(token)};expires=${expires};path=/`;
  try {
    sessionStorage.setItem(PAL_AUTH_STORAGE_KEY, token);
  } catch {
    // sessionStorage may be blocked in strict embeds — cookie is the primary store.
  }
}

export function readStoredPalisadeToken(): string | null {
  try {
    const fromStorage = sessionStorage.getItem(PAL_AUTH_STORAGE_KEY);
    if (fromStorage) {
      return fromStorage;
    }
  } catch {
    // ignore
  }

  const prefix = `${PAL_AUTH_COOKIE}=`;
  try {
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) {
        continue;
      }
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  } catch {
    // ignore malformed cookies
  }
  return null;
}

export function extractConnectedToken(data: unknown): string | null {
  if (!data || typeof data !== 'object') {
    return null;
  }
  const payload = data as { type?: string; code?: string; token?: string };
  if (payload.type === 'EVENT' && payload.code === PAL_EVENT_CONNECTED && typeof payload.token === 'string') {
    return payload.token;
  }
  // Some builds nest token under data
  const nested = data as { data?: { code?: string; token?: string }; type?: string };
  if (
    nested.type === 'EVENT' &&
    nested.data?.code === PAL_EVENT_CONNECTED &&
    typeof nested.data.token === 'string'
  ) {
    return nested.data.token;
  }
  return null;
}

export async function fetchPalisadeWallet(input: {
  token: string;
  clientId: string;
  environment?: string;
}): Promise<Wallet> {
  const base = resolvePalisadeApiBase(input.environment);
  const response = await fetch(`${base}/api/v1/connection/wallets`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${input.token}`,
      'X-Client-ID': input.clientId,
      'X-Origin': window.location.origin,
    },
  });

  if (!response.ok) {
    throw new Error(`Palisade wallet lookup failed (${response.status})`);
  }

  return (await response.json()) as Wallet;
}

/**
 * Capture CONNECTED tokens from the Palisade popup. Always re-write the cookie
 * with encoding so the SDK's later calls can succeed too.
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

    const clientId = options?.clientId ?? import.meta.env.VITE_PALISADE_CLIENT_ID ?? '';
    if (!clientId || !options?.onWallet) {
      return;
    }

    void fetchPalisadeWallet({ token, clientId })
      .then((wallet) => options.onWallet?.(wallet))
      .catch((err: unknown) => {
        options.onFailure?.(err instanceof Error ? err : new Error(String(err)));
      });
  };

  // Bubble phase (default): run after the SDK listener so our encoded cookie
  // overwrites the SDK's unencoded write before we fetch.
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** After PAL.ERROR.103, reload wallet using the token we captured from the popup. */
export async function recoverPalisadeWallet(clientId: string): Promise<Wallet | null> {
  const token = readStoredPalisadeToken();
  if (!token) {
    return null;
  }
  setPalisadeAuthCookie(token);
  try {
    return await fetchPalisadeWallet({ token, clientId });
  } catch {
    return null;
  }
}
