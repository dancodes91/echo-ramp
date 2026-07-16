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
});
