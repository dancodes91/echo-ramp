const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Accepts a 20-byte hex address. Checksum (EIP-55) is not required. */
export function isValidEvmAddress(address: string): boolean {
  return EVM_ADDRESS_RE.test(address);
}

/** Lowercase hex for uniqueness; XRPL addresses must not use this helper. */
export function normalizeEvmAddress(address: string): string {
  return address.trim().toLowerCase();
}
