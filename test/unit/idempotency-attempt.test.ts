import { describe, expect, it } from 'vitest';

import {
  idempotencyKeyForAttempt,
  payoutAttemptFor,
} from '../../dashboard/lib/idempotency-attempt.ts';

describe('idempotency attempts', () => {
  it('reuses one key until the attempt changes', () => {
    const first = idempotencyKeyForAttempt('quote-a');
    expect(idempotencyKeyForAttempt('quote-a')).toBe(first);
    expect(idempotencyKeyForAttempt('quote-b')).not.toBe(first);
  });

  it('keeps the first payout token with that key', () => {
    const first = payoutAttemptFor('payout-a', 'token-a');
    const retry = payoutAttemptFor('payout-a', 'token-b');
    expect(retry).toEqual({ key: first.key, userToken: 'token-a' });
  });
});
