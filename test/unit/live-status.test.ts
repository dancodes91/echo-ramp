import { describe, expect, it } from 'vitest';

import { isInFlightStatus, livePollInterval } from '../../dashboard/lib/query/inFlight.ts';

describe('live status polling', () => {
  it('polls only while a row is in flight', () => {
    expect(isInFlightStatus('submitted')).toBe(true);
    expect(isInFlightStatus('confirmed')).toBe(false);
    expect(livePollInterval(['pending', 'confirmed'])).toBe(4_000);
    expect(livePollInterval(['confirmed', 'failed'])).toBe(false);
  });
});
