import { describe, expect, it } from 'vitest';

import { widgetCsp } from './csp.js';

describe('widgetCsp', () => {
  it('allows Privy iframes and does not set frame-ancestors none', () => {
    const policy = widgetCsp({});
    expect(policy).toContain("frame-src https://auth.privy.io");
    expect(policy).toContain("frame-ancestors 'self'");
    expect(policy).not.toContain("frame-ancestors 'none'");
  });
});
