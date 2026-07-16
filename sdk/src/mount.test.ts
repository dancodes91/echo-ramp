import { describe, expect, it } from 'vitest';

import { resolveApiBaseUrl, resolveWidgetBaseUrl } from './post-message.js';

describe('sdk url resolution', () => {
  it('resolves sandbox defaults', () => {
    expect(resolveApiBaseUrl('sandbox')).toBe('http://localhost:3000');
    expect(resolveWidgetBaseUrl('sandbox')).toBe('http://localhost:5173');
  });

  it('strips trailing slashes from overrides', () => {
    expect(resolveApiBaseUrl('sandbox', 'http://api.test/')).toBe('http://api.test');
  });
});
