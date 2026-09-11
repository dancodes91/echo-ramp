/**
 * Display and input helpers for decimal money strings.
 *
 * Settlement math stays on the server with bigint. These helpers never round
 * a financial amount — they only validate user input and format for UI.
 */

import { z } from 'zod';

const AMOUNT_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/;

export function isValidAmount(value: string): boolean {
  const trimmed = value.trim();
  if (!AMOUNT_PATTERN.test(trimmed)) {
    return false;
  }
  return /[1-9]/.test(trimmed);
}

export const amountSchema = z
  .string()
  .trim()
  .refine(isValidAmount, 'Use a positive decimal amount with up to 6 fractional digits');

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

/** Format integer base units plus decimals without using `number`. */
export function formatBaseUnits(base: string, decimals: number): string {
  const negative = base.startsWith('-');
  const digits = (negative ? base.slice(1) : base).replace(/^0+(?=\d)/, '') || '0';
  if (decimals <= 0) {
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return negative ? `-${grouped}` : grouped;
  }
  const padded = digits.padStart(decimals + 1, '0');
  const splitAt = padded.length - decimals;
  const whole = padded.slice(0, splitAt).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = padded.slice(splitAt).replace(/0+$/, '');
  const body = frac.length > 0 ? `${whole}.${frac}` : whole;
  return negative ? `-${body}` : body;
}

/**
 * Chart pixels require a JS number. Call this only at a chart boundary and
 * never feed the result back into quotes, orders, or balances.
 */
export function decimalToChartNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}
