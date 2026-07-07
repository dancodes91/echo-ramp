const XRPL_CLASSIC_ADDRESS_RE = /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/;

/** Validates an XRPL classic account address (r-prefix, base58). */
export function isValidXrplClassicAddress(address: string): boolean {
  return XRPL_CLASSIC_ADDRESS_RE.test(address);
}
