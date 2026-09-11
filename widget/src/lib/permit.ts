export function splitEip2612Signature(signature: string): { r: string; s: string; v: number } {
  const hex = signature.startsWith('0x') ? signature.slice(2) : signature;
  if (hex.length < 130) {
    throw new Error('Permit signature is too short');
  }
  const r = `0x${hex.slice(0, 64)}`;
  const s = `0x${hex.slice(64, 128)}`;
  const vRaw = Number.parseInt(hex.slice(128, 130), 16);
  const v = vRaw < 27 ? vRaw + 27 : vRaw;
  return { r, s, v };
}

export function permitNonce(typedData: Record<string, unknown> | null | undefined): number {
  const message = typedData?.message;
  if (!message || typeof message !== 'object') {
    return 0;
  }
  const nonce = (message as { nonce?: unknown }).nonce;
  if (typeof nonce === 'number' && Number.isInteger(nonce) && nonce >= 0) {
    return nonce;
  }
  if (typeof nonce === 'string' && /^\d+$/.test(nonce)) {
    return Number.parseInt(nonce, 10);
  }
  return 0;
}
