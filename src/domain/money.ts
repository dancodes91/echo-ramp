/**
 * Canonical money representation for every financial path in Echo.
 *
 * Amounts are integer base units in a `bigint`; floating point is never used.
 * Rates are exact rationals, so a provider rate string loses nothing on the way
 * in and rounding only ever happens where the caller asks for it by name.
 *
 * Provider amount formats (Honeycoin decimal strings, OnMeta wei fields, Privy
 * decimal strings) are converted at the adapter boundary and never travel
 * further into the application.
 */
import { MoneyError } from '../errors/money.error.js';

/** Largest token scale we accept. 18 covers ETH/WETH; the ceiling is slack. */
const MAX_DECIMALS = 36;

const BPS_DENOMINATOR = 10_000n;

/** Decimal string with an optional sign. No exponents, no whitespace, no separators. */
const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

/**
 * How to resolve a division that does not land on an exact base unit.
 *
 * - `floor` toward negative infinity
 * - `ceil` toward positive infinity
 * - `trunc` toward zero
 * - `half_up` to nearest, ties away from zero
 *
 * There is deliberately no default: every lossy operation names its rounding.
 */
export type Rounding = 'floor' | 'ceil' | 'trunc' | 'half_up';

/** An amount of one asset, as integer base units at a fixed scale. */
export interface Money {
  readonly base: bigint;
  readonly decimals: number;
  /** Normalised upper-case symbol, e.g. `USDC`, `NGN`. */
  readonly asset: string;
}

/** An exact conversion rate held as a rational so no precision is lost. */
export interface Rate {
  readonly numerator: bigint;
  readonly denominator: bigint;
  readonly from: string;
  readonly to: string;
}

/** A gross amount split into the fee taken and the net that moves. */
export interface FeeSplit {
  readonly gross: Money;
  readonly fee: Money;
  readonly net: Money;
}

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function assertValidDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    throw new MoneyError(
      'money_invalid_decimals',
      `Decimals must be an integer between 0 and ${MAX_DECIMALS}`,
      { decimals },
    );
  }
}

function normaliseAsset(asset: string): string {
  const trimmed = asset.trim().toUpperCase();
  if (trimmed.length === 0) {
    throw new MoneyError('money_invalid_asset', 'Asset symbol must not be empty');
  }
  return trimmed;
}

/**
 * Integer division with the caller's rounding rule. `denominator` must be
 * positive so the sign of the result is carried entirely by the numerator.
 */
export function divideWithRounding(
  numerator: bigint,
  denominator: bigint,
  rounding: Rounding,
): bigint {
  if (denominator <= 0n) {
    throw new MoneyError('money_invalid_rate', 'Denominator must be positive', {
      denominator: denominator.toString(),
    });
  }

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) {
    return quotient;
  }

  switch (rounding) {
    case 'trunc':
      return quotient;
    case 'floor':
      return numerator < 0n ? quotient - 1n : quotient;
    case 'ceil':
      return numerator > 0n ? quotient + 1n : quotient;
    case 'half_up': {
      const doubledRemainder = (remainder < 0n ? -remainder : remainder) * 2n;
      if (doubledRemainder < denominator) {
        return quotient;
      }
      return numerator < 0n ? quotient - 1n : quotient + 1n;
    }
  }
}

/** Build a Money from base units that are already at `decimals` scale. */
export function money(base: bigint, decimals: number, asset: string): Money {
  assertValidDecimals(decimals);
  return { base, decimals, asset: normaliseAsset(asset) };
}

/**
 * Parse provider or user input.
 *
 * If the string carries more precision than `decimals` can hold, the caller
 * must name a rounding rule; otherwise this throws rather than quietly
 * discarding value.
 */
export function moneyFromDecimalString(
  value: string,
  decimals: number,
  asset: string,
  rounding?: Rounding,
): Money {
  assertValidDecimals(decimals);

  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value)) {
    throw new MoneyError('money_invalid_amount', 'Amount must be a plain decimal string', {
      value,
      asset,
    });
  }

  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [wholePart = '0', fractionPart = ''] = unsigned.split('.');

  let base: bigint;
  if (fractionPart.length <= decimals) {
    const padded = fractionPart.padEnd(decimals, '0');
    base = BigInt(`${wholePart}${padded}`);
  } else {
    if (!rounding) {
      throw new MoneyError(
        'money_precision_loss',
        `Amount ${value} carries more precision than ${decimals} decimals can hold; pass an explicit rounding rule to accept the loss`,
        { value, decimals, asset },
      );
    }
    const kept = fractionPart.slice(0, decimals);
    const dropped = fractionPart.slice(decimals);
    const scaled = BigInt(`${wholePart}${kept}${dropped}`);
    base = divideWithRounding(negative ? -scaled : scaled, pow10(dropped.length), rounding);
    return money(base, decimals, asset);
  }

  return money(negative ? -base : base, decimals, asset);
}

/** Parse base units supplied as a string, e.g. an on-chain or wei-style value. */
export function moneyFromBaseUnits(base: string | bigint, decimals: number, asset: string): Money {
  if (typeof base === 'bigint') {
    return money(base, decimals, asset);
  }
  if (!/^-?\d+$/.test(base)) {
    throw new MoneyError('money_invalid_amount', 'Base units must be an integer string', {
      base,
      asset,
    });
  }
  return money(BigInt(base), decimals, asset);
}

export function zeroMoney(decimals: number, asset: string): Money {
  return money(0n, decimals, asset);
}

/**
 * Canonical fixed-scale decimal string, suitable for wire and display.
 * `trim` drops insignificant trailing zeros for UI use.
 */
export function formatMoney(value: Money, options: { trim?: boolean } = {}): string {
  const negative = value.base < 0n;
  const absolute = (negative ? -value.base : value.base).toString();

  let whole: string;
  let fraction: string;
  if (value.decimals === 0) {
    whole = absolute;
    fraction = '';
  } else {
    const padded = absolute.padStart(value.decimals + 1, '0');
    whole = padded.slice(0, padded.length - value.decimals);
    fraction = padded.slice(padded.length - value.decimals);
  }

  if (options.trim) {
    fraction = fraction.replace(/0+$/, '');
  }

  const magnitude = fraction.length > 0 ? `${whole}.${fraction}` : whole;
  return negative ? `-${magnitude}` : magnitude;
}

/** The integer base units, as a string safe for a `NUMERIC(78,0)` column. */
export function toBaseUnitsString(value: Money): string {
  return value.base.toString();
}

function assertSameAsset(left: Money, right: Money): void {
  if (left.asset !== right.asset || left.decimals !== right.decimals) {
    throw new MoneyError('money_asset_mismatch', 'Cannot combine amounts of different assets', {
      left: { asset: left.asset, decimals: left.decimals },
      right: { asset: right.asset, decimals: right.decimals },
    });
  }
}

export function addMoney(left: Money, right: Money): Money {
  assertSameAsset(left, right);
  return money(left.base + right.base, left.decimals, left.asset);
}

export function subtractMoney(left: Money, right: Money): Money {
  assertSameAsset(left, right);
  return money(left.base - right.base, left.decimals, left.asset);
}

export function negateMoney(value: Money): Money {
  return money(-value.base, value.decimals, value.asset);
}

export function absMoney(value: Money): Money {
  return money(value.base < 0n ? -value.base : value.base, value.decimals, value.asset);
}

export function sumMoney(values: readonly Money[], decimals: number, asset: string): Money {
  return values.reduce<Money>((total, value) => addMoney(total, value), zeroMoney(decimals, asset));
}

/** -1 when left is smaller, 0 when equal, 1 when larger. */
export function compareMoney(left: Money, right: Money): -1 | 0 | 1 {
  assertSameAsset(left, right);
  if (left.base < right.base) {
    return -1;
  }
  return left.base > right.base ? 1 : 0;
}

export function equalsMoney(left: Money, right: Money): boolean {
  return compareMoney(left, right) === 0;
}

function fractionalDigitCount(value: string): number {
  const dot = value.indexOf('.');
  return dot < 0 ? 0 : value.length - dot - 1;
}

/**
 * Exact equality of two plain decimal strings, with no floating point.
 *
 * `"10"`, `"10.0"` and `"10.00"` compare equal. Non-decimal input is never
 * equal — callers that need a looser fallback compare the raw strings themselves.
 * Used at adapter boundaries where providers send decimal strings that must
 * match an order amount without ever becoming a `number` (rule 8).
 */
export function equalsDecimalString(left: string, right: string): boolean {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }
  if (!DECIMAL_PATTERN.test(left) || !DECIMAL_PATTERN.test(right)) {
    return false;
  }

  const decimals = Math.max(fractionalDigitCount(left), fractionalDigitCount(right));
  // Asset is irrelevant for a pure magnitude compare; a private placeholder
  // keeps assertSameAsset happy without inventing a currency.
  return equalsMoney(
    moneyFromDecimalString(left, decimals, 'CMP'),
    moneyFromDecimalString(right, decimals, 'CMP'),
  );
}

export function isZeroMoney(value: Money): boolean {
  return value.base === 0n;
}

export function isNegativeMoney(value: Money): boolean {
  return value.base < 0n;
}

export function isPositiveMoney(value: Money): boolean {
  return value.base > 0n;
}

export function minMoney(left: Money, right: Money): Money {
  return compareMoney(left, right) <= 0 ? left : right;
}

export function maxMoney(left: Money, right: Money): Money {
  return compareMoney(left, right) >= 0 ? left : right;
}

/**
 * Move an amount to a different scale. Widening is exact; narrowing needs an
 * explicit rounding rule.
 */
export function rescaleMoney(value: Money, decimals: number, rounding?: Rounding): Money {
  assertValidDecimals(decimals);
  if (decimals === value.decimals) {
    return value;
  }
  if (decimals > value.decimals) {
    return money(value.base * pow10(decimals - value.decimals), decimals, value.asset);
  }

  const divisor = pow10(value.decimals - decimals);
  if (!rounding) {
    if (value.base % divisor !== 0n) {
      throw new MoneyError(
        'money_precision_loss',
        `Rescaling ${formatMoney(value)} ${value.asset} to ${decimals} decimals would lose value; pass an explicit rounding rule`,
        { asset: value.asset, from: value.decimals, to: decimals },
      );
    }
    return money(value.base / divisor, decimals, value.asset);
  }
  return money(divideWithRounding(value.base, divisor, rounding), decimals, value.asset);
}

/** Build an exact rate from a provider's decimal string, e.g. `"100.2791494"`. */
export function rateFromDecimalString(value: string, from: string, to: string): Rate {
  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value)) {
    throw new MoneyError('money_invalid_rate', 'Rate must be a plain decimal string', { value });
  }

  const negative = value.startsWith('-');
  if (negative) {
    throw new MoneyError('money_invalid_rate', 'Rate must not be negative', { value });
  }

  const [wholePart = '0', fractionPart = ''] = value.split('.');
  const numerator = BigInt(`${wholePart}${fractionPart}`);
  if (numerator === 0n) {
    throw new MoneyError('money_invalid_rate', 'Rate must not be zero', { value });
  }

  return {
    numerator,
    denominator: pow10(fractionPart.length),
    from: normaliseAsset(from),
    to: normaliseAsset(to),
  };
}

export function rateFromRatio(numerator: bigint, denominator: bigint, from: string, to: string): Rate {
  if (numerator <= 0n || denominator <= 0n) {
    throw new MoneyError('money_invalid_rate', 'Rate numerator and denominator must be positive', {
      numerator: numerator.toString(),
      denominator: denominator.toString(),
    });
  }
  return { numerator, denominator, from: normaliseAsset(from), to: normaliseAsset(to) };
}

export function invertRate(rate: Rate): Rate {
  return {
    numerator: rate.denominator,
    denominator: rate.numerator,
    from: rate.to,
    to: rate.from,
  };
}

/** Render a rate for display or audit at a chosen precision. */
export function formatRate(rate: Rate, decimals: number, rounding: Rounding): string {
  assertValidDecimals(decimals);
  const scaled = divideWithRounding(rate.numerator * pow10(decimals), rate.denominator, rounding);
  return formatMoney(money(scaled, decimals, rate.to));
}

/**
 * Convert an amount through a rate.
 *
 * The whole computation is one rational division, so intermediate values never
 * round: only the final base unit does, using the caller's rule.
 */
export function applyRate(
  value: Money,
  rate: Rate,
  target: { decimals: number; asset?: string },
  rounding: Rounding,
): Money {
  assertValidDecimals(target.decimals);

  if (value.asset !== rate.from) {
    throw new MoneyError('money_asset_mismatch', 'Rate does not apply to this asset', {
      amountAsset: value.asset,
      rateFrom: rate.from,
      rateTo: rate.to,
    });
  }

  const targetAsset = normaliseAsset(target.asset ?? rate.to);
  const numerator = value.base * rate.numerator * pow10(target.decimals);
  const denominator = rate.denominator * pow10(value.decimals);
  return money(divideWithRounding(numerator, denominator, rounding), target.decimals, targetAsset);
}

function assertValidBps(bps: number): void {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new MoneyError('money_invalid_amount', 'Basis points must be an integer from 0 to 10000', {
      bps,
    });
  }
}

/** The fee itself, at the same asset and scale as the input. */
export function applyBps(value: Money, bps: number, rounding: Rounding): Money {
  assertValidBps(bps);
  const numerator = value.base * BigInt(bps);
  return money(divideWithRounding(numerator, BPS_DENOMINATOR, rounding), value.decimals, value.asset);
}

/**
 * Split a gross amount into fee and net.
 *
 * `net` is derived by subtraction rather than a second division, so
 * `fee + net === gross` always holds and no base unit can leak.
 */
export function splitFeeBps(gross: Money, bps: number, rounding: Rounding): FeeSplit {
  const fee = applyBps(gross, bps, rounding);
  return { gross, fee, net: subtractMoney(gross, fee) };
}
