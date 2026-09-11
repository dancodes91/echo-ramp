/**
 * Display and input helpers for decimal money strings.
 * Settlement math stays on the server with bigint — these never round.
 */

const AMOUNT_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/;

export function isValidAmount(value: string): boolean {
  const trimmed = value.trim();
  if (!AMOUNT_PATTERN.test(trimmed)) {
    return false;
  }
  return /[1-9]/.test(trimmed);
}

export function amountError(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return 'Enter an amount';
  }
  if (!isValidAmount(trimmed)) {
    return 'Use a positive decimal amount with up to 6 fractional digits';
  }
  return null;
}

/** Group a plain decimal string for display. Does not convert through IEEE-754. */
export function formatDecimalDisplay(amount: string | null | undefined): string {
  if (amount == null || amount === '') {
    return '—';
  }
  const trimmed = amount.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholeRaw, fraction = ''] = unsigned.split('.');
  if (!/^\d+$/.test(wholeRaw ?? '') || (fraction.length > 0 && !/^\d+$/.test(fraction))) {
    return trimmed;
  }
  const whole = (wholeRaw || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = fraction.length > 0 ? `${whole}.${fraction}` : whole;
  return negative ? `-${body}` : body;
}

export function decimalToBaseUnits(amount: string, decimals: number): bigint {
  const trimmed = amount.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error('Invalid amount');
  }
  const [whole = '0', frac = ''] = trimmed.split('.');
  if (frac.length > decimals) {
    throw new Error('Too many fractional digits');
  }
  const padded = frac.padEnd(decimals, '0');
  const combined = `${whole}${padded}`.replace(/^0+(?=\d)/, '') || '0';
  return BigInt(combined);
}

export function chainIdFromCaip2(chain: string): number | null {
  const match = /eip155:(\d+)/i.exec(chain);
  if (!match?.[1]) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}
