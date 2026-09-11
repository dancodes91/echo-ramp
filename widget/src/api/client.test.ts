import { describe, expect, it } from 'vitest';

import { userMessageFromProblem } from './client.js';

describe('ApiClient messages', () => {
  it('maps quote_expired to user-friendly copy', () => {
    expect(
      userMessageFromProblem({
        type: 'x',
        title: 'x',
        status: 422,
        detail: 'x',
        error_code: 'quote_expired',
      }),
    ).toMatch(/expired/i);
  });

  it('maps account switch rejection to user-friendly copy', () => {
    expect(
      userMessageFromProblem({
        type: 'x',
        title: 'x',
        status: 409,
        detail: 'x',
        error_code: 'account_switch_not_allowed',
      }),
    ).toMatch(/before funding/i);
  });

  it('maps identity_conflict for a Privy DID already bound to another user', () => {
    expect(
      userMessageFromProblem({
        type: 'x',
        title: 'x',
        status: 409,
        detail: 'x',
        error_code: 'identity_conflict',
      }),
    ).toMatch(/already linked/i);
  });
});
