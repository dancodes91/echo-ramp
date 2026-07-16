/** Fiat: 2 decimals; crypto/unknown: trailing zeros trimmed (max 8 dp). */
export function fmtAmount(value: string | number | null | undefined, { fiat = false } = {}): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? '');
  return num.toLocaleString('en-US', {
    minimumFractionDigits: fiat ? 2 : 0,
    maximumFractionDigits: fiat ? 2 : 8,
  });
}

export function short(value: string | null | undefined, n = 18): string {
  if (!value) return '—';
  return value.length > n ? `${value.slice(0, n)}…` : value;
}
