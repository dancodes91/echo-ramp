const PROBE_NAME = '__echo_cookie_probe';

/**
 * Palisade keeps its session JWT in a cookie on whatever origin loads the SDK —
 * here, the widget iframe. Browsers that block cookie access for cross-site
 * frames (Safari ITP, strict third-party cookie settings) silently drop that
 * write, and wallet connect then fails after the passkey step with no useful
 * error. Probing up front lets the widget explain it instead.
 */
export function canPersistCookie(): boolean {
  try {
    document.cookie = `${PROBE_NAME}=1;path=/`;
    const stored = document.cookie
      .split(';')
      .some((entry) => entry.trim().startsWith(`${PROBE_NAME}=`));
    document.cookie = `${PROBE_NAME}=;path=/;expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    return stored;
  } catch {
    return false;
  }
}
