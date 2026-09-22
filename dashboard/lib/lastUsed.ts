/**
 * Account-scoped last-used form values for corridor flows.
 * Never seed demo MSISDNs or PIX keys — empty until the user types or restores.
 */

const PREFIX = 'rheza.lastUsed';

export function readLastUsed<T extends Record<string, string>>(
  accountId: string | null,
  key: string,
  defaults: T,
): T {
  if (!accountId || typeof window === 'undefined') {
    return defaults;
  }
  try {
    const raw = window.localStorage.getItem(`${PREFIX}.${accountId}.${key}`);
    if (!raw) {
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<T>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function writeLastUsed(
  accountId: string | null,
  key: string,
  value: Record<string, string>,
) {
  if (!accountId || typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(`${PREFIX}.${accountId}.${key}`, JSON.stringify(value));
  } catch {
    // Ignore quota / private mode.
  }
}

export function readLastRegion(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage.getItem(`${PREFIX}.paymentsRegion`);
}

export function writeLastRegion(region: string) {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(`${PREFIX}.paymentsRegion`, region);
}
