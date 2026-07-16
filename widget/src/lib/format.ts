/** Fiat: always 2 decimals. Crypto: trailing zeros trimmed, up to 8 decimals. */
export function formatAmount(
  value: string | number | null | undefined,
  opts: { crypto?: boolean } = {},
): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return String(value);
  }
  if (opts.crypto) {
    return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 8 });
  }
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Plain (no grouping) representation for input defaults, e.g. "1000.00000000" → "1000". */
export function plainAmount(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  const num = Number(value);
  return Number.isFinite(num) ? String(num) : value;
}
