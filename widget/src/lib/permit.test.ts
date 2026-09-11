import { describe, expect, it } from 'vitest';

import { permitNonce, splitEip2612Signature } from './permit.js';

describe('splitEip2612Signature', () => {
  it('splits r, s, v from a 65-byte signature', () => {
    const r = '11'.repeat(32);
    const s = '22'.repeat(32);
    const sig = `0x${r}${s}1c`;
    expect(splitEip2612Signature(sig)).toEqual({
      r: `0x${r}`,
      s: `0x${s}`,
      v: 28,
    });
  });
});

describe('permitNonce', () => {
  it('reads a numeric nonce from typed data', () => {
    expect(permitNonce({ message: { nonce: 7 } })).toBe(7);
    expect(permitNonce({ message: { nonce: '3' } })).toBe(3);
    expect(permitNonce(null)).toBe(0);
  });
});
