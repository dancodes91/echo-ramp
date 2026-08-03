/** Normalize XRPL currency codes (ASCII ≤3 or 160-bit hex) for comparison. */
export function normalizeCurrencyHex(value: string): string {
  const trimmed = value.trim().toUpperCase();
  if (/^[0-9A-F]{40}$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed === 'XRP') {
    return 'XRP';
  }
  if (trimmed.length <= 3) {
    return trimmed;
  }
  let hex = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    hex += trimmed.charCodeAt(i).toString(16).toUpperCase().padStart(2, '0');
  }
  return hex.padEnd(40, '0');
}
