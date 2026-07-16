/**
 * Stub-mode Plaid tokens (link-sandbox-stub-…, transfer-link-stub-…) are not
 * real Plaid tokens, so Plaid Link cannot open them. Screens detect these and
 * short-circuit the Plaid UI instead.
 */
export function isStubPlaidToken(token: string | null | undefined): boolean {
  return Boolean(token && token.includes('-stub-'));
}

export function stubPublicToken(linkId: string): string {
  return `public-sandbox-stub-${linkId.slice(0, 8)}`;
}
