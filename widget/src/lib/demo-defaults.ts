/**
 * Prefill helpers for demo sessions (created via /v1/dev with metadata.demo).
 * They generate plausible values so a walkthrough needs no manual typing;
 * production sessions keep empty inputs.
 */

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const HEX = '0123456789ABCDEF';

function randomFrom(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function isDemoSession(session: { metadata: Record<string, unknown> }): boolean {
  return session.metadata?.demo === true;
}

/** Random XRPL classic address shape, e.g. rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh */
export function randomXrplAddress(): string {
  return `r${randomFrom(BASE58, 33)}`;
}

/** Random dummy tx hash, e.g. ABC123DEF4567890XRPLTXHASH-style. */
export function randomTxHash(): string {
  return `DEMO${randomFrom(HEX, 28)}`;
}
