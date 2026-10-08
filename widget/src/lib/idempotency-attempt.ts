const keys = new Map<string, string>();
const payouts = new Map<string, { key: string; userToken: string }>();

/** One key for the same attempt. A new quote, amount, or destination gets a new key. */
export function idempotencyKeyForAttempt(fingerprint: string): string {
  const existing = keys.get(fingerprint);
  if (existing) {
    return existing;
  }
  const next = crypto.randomUUID();
  keys.set(fingerprint, next);
  return next;
}

/** Keeps the payout token with the key so a retry sends the same request. */
export function payoutAttemptFor(
  fingerprint: string,
  userToken: string,
): { key: string; userToken: string } {
  const existing = payouts.get(fingerprint);
  if (existing) {
    return existing;
  }
  const next = { key: crypto.randomUUID(), userToken };
  payouts.set(fingerprint, next);
  return next;
}

export function clearPayoutAttempt(fingerprint: string): void {
  payouts.delete(fingerprint);
}
