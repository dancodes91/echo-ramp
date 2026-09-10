import { describe, expect, it } from 'vitest';

import {
  addMoney,
  applyBps,
  applyRate,
  compareMoney,
  divideWithRounding,
  equalsDecimalString,
  formatMoney,
  formatRate,
  invertRate,
  isZeroMoney,
  maxMoney,
  minMoney,
  money,
  moneyFromBaseUnits,
  moneyFromDecimalString,
  rateFromDecimalString,
  rescaleMoney,
  splitFeeBps,
  subtractMoney,
  sumMoney,
  toBaseUnitsString,
  zeroMoney,
} from '../../src/domain/money.js';
import { MoneyError } from '../../src/errors/money.error.js';

describe('divideWithRounding', () => {
  it('rounds positive quotients by rule', () => {
    expect(divideWithRounding(7n, 2n, 'floor')).toBe(3n);
    expect(divideWithRounding(7n, 2n, 'trunc')).toBe(3n);
    expect(divideWithRounding(7n, 2n, 'ceil')).toBe(4n);
    expect(divideWithRounding(7n, 2n, 'half_up')).toBe(4n);
  });

  it('distinguishes floor from trunc on negatives', () => {
    expect(divideWithRounding(-7n, 2n, 'floor')).toBe(-4n);
    expect(divideWithRounding(-7n, 2n, 'trunc')).toBe(-3n);
    expect(divideWithRounding(-7n, 2n, 'ceil')).toBe(-3n);
    expect(divideWithRounding(-7n, 2n, 'half_up')).toBe(-4n);
  });

  it('breaks half_up ties away from zero and leaves others alone', () => {
    expect(divideWithRounding(5n, 3n, 'half_up')).toBe(2n);
    expect(divideWithRounding(4n, 3n, 'half_up')).toBe(1n);
    expect(divideWithRounding(-5n, 3n, 'half_up')).toBe(-2n);
  });

  it('returns exact quotients untouched', () => {
    expect(divideWithRounding(8n, 2n, 'ceil')).toBe(4n);
    expect(divideWithRounding(-8n, 2n, 'ceil')).toBe(-4n);
  });

  it('rejects a non-positive denominator', () => {
    expect(() => divideWithRounding(1n, 0n, 'floor')).toThrow(MoneyError);
    expect(() => divideWithRounding(1n, -2n, 'floor')).toThrow(MoneyError);
  });
});

describe('moneyFromDecimalString', () => {
  it('parses to base units at the asset scale', () => {
    expect(moneyFromDecimalString('1.5', 6, 'USDC').base).toBe(1_500_000n);
    expect(moneyFromDecimalString('100', 6, 'USDC').base).toBe(100_000_000n);
    expect(moneyFromDecimalString('0', 2, 'NGN').base).toBe(0n);
    expect(moneyFromDecimalString('0.01', 2, 'NGN').base).toBe(1n);
  });

  it('parses negatives', () => {
    expect(moneyFromDecimalString('-1.5', 6, 'USDC').base).toBe(-1_500_000n);
  });

  it('normalises the asset symbol', () => {
    expect(moneyFromDecimalString('1', 6, ' usdc ').asset).toBe('USDC');
  });

  it('holds the smallest unit of an 18-decimal token', () => {
    const dust = moneyFromDecimalString('0.000000000000000001', 18, 'WETH');
    expect(dust.base).toBe(1n);
    expect(formatMoney(dust)).toBe('0.000000000000000001');
  });

  it('refuses to silently drop precision', () => {
    expect(() => moneyFromDecimalString('1.1234567', 6, 'USDC')).toThrow(MoneyError);
  });

  it('drops precision only when a rounding rule is named', () => {
    expect(moneyFromDecimalString('1.1234565', 6, 'USDC', 'half_up').base).toBe(1_123_457n);
    expect(moneyFromDecimalString('1.1234565', 6, 'USDC', 'floor').base).toBe(1_123_456n);
    expect(moneyFromDecimalString('-1.1234565', 6, 'USDC', 'half_up').base).toBe(-1_123_457n);
    expect(moneyFromDecimalString('-1.1234565', 6, 'USDC', 'floor').base).toBe(-1_123_457n);
    expect(moneyFromDecimalString('-1.1234565', 6, 'USDC', 'trunc').base).toBe(-1_123_456n);
  });

  it('rejects anything that is not a plain decimal string', () => {
    for (const value of ['', ' 1.0', '1e6', '1,000', '+1', 'abc', '1.', '.1', 'NaN']) {
      expect(() => moneyFromDecimalString(value, 6, 'USDC')).toThrow(MoneyError);
    }
  });

  it('rejects an out-of-range scale or an empty asset', () => {
    expect(() => moneyFromDecimalString('1', -1, 'USDC')).toThrow(MoneyError);
    expect(() => moneyFromDecimalString('1', 1.5, 'USDC')).toThrow(MoneyError);
    expect(() => moneyFromDecimalString('1', 6, '   ')).toThrow(MoneyError);
  });
});

describe('moneyFromBaseUnits', () => {
  it('accepts wei-style integer strings', () => {
    expect(moneyFromBaseUnits('2500000000000000000', 18, 'WETH').base).toBe(
      2_500_000_000_000_000_000n,
    );
  });

  it('rejects a decimal string', () => {
    expect(() => moneyFromBaseUnits('2.5', 18, 'WETH')).toThrow(MoneyError);
  });
});

describe('formatMoney', () => {
  it('round-trips through a fixed-scale decimal string', () => {
    const amount = moneyFromDecimalString('1234.567890', 6, 'USDC');
    expect(formatMoney(amount)).toBe('1234.567890');
    expect(toBaseUnitsString(amount)).toBe('1234567890');
  });

  it('keeps the scale by default and trims only when asked', () => {
    const amount = moneyFromDecimalString('1.5', 6, 'USDC');
    expect(formatMoney(amount)).toBe('1.500000');
    expect(formatMoney(amount, { trim: true })).toBe('1.5');
  });

  it('formats zero, sub-unit and negative values', () => {
    expect(formatMoney(zeroMoney(2, 'USD'))).toBe('0.00');
    expect(formatMoney(zeroMoney(2, 'USD'), { trim: true })).toBe('0');
    expect(formatMoney(money(1n, 6, 'USDC'))).toBe('0.000001');
    expect(formatMoney(money(-1n, 6, 'USDC'))).toBe('-0.000001');
    expect(formatMoney(money(-150n, 2, 'USD'))).toBe('-1.50');
  });

  it('formats a scale of zero', () => {
    expect(formatMoney(money(1500n, 0, 'JPY'))).toBe('1500');
  });
});

describe('money arithmetic', () => {
  const ten = moneyFromDecimalString('10', 6, 'USDC');
  const three = moneyFromDecimalString('3', 6, 'USDC');

  it('adds and subtracts within one asset', () => {
    expect(formatMoney(addMoney(ten, three), { trim: true })).toBe('13');
    expect(formatMoney(subtractMoney(three, ten), { trim: true })).toBe('-7');
  });

  it('refuses to mix assets or scales', () => {
    const usdt = moneyFromDecimalString('10', 6, 'USDT');
    const usdc18 = money(10n, 18, 'USDC');
    expect(() => addMoney(ten, usdt)).toThrow(MoneyError);
    expect(() => addMoney(ten, usdc18)).toThrow(MoneyError);
    expect(() => compareMoney(ten, usdt)).toThrow(MoneyError);
  });

  it('sums a list, including the empty one', () => {
    expect(formatMoney(sumMoney([ten, three], 6, 'USDC'), { trim: true })).toBe('13');
    expect(isZeroMoney(sumMoney([], 6, 'USDC'))).toBe(true);
  });

  it('compares and picks extremes', () => {
    expect(compareMoney(three, ten)).toBe(-1);
    expect(compareMoney(ten, ten)).toBe(0);
    expect(compareMoney(ten, three)).toBe(1);
    expect(minMoney(ten, three)).toBe(three);
    expect(maxMoney(ten, three)).toBe(ten);
  });
});

describe('rescaleMoney', () => {
  it('widens exactly', () => {
    const usdc = moneyFromDecimalString('1.5', 6, 'USDC');
    expect(rescaleMoney(usdc, 18).base).toBe(1_500_000_000_000_000_000n);
  });

  it('narrows without rounding when nothing is lost', () => {
    const wei = moneyFromDecimalString('1.5', 18, 'DAI');
    expect(rescaleMoney(wei, 6).base).toBe(1_500_000n);
  });

  it('refuses a lossy narrowing unless rounding is named', () => {
    const wei = moneyFromBaseUnits('1500000000000000001', 18, 'DAI');
    expect(() => rescaleMoney(wei, 6)).toThrow(MoneyError);
    expect(rescaleMoney(wei, 6, 'floor').base).toBe(1_500_000n);
    expect(rescaleMoney(wei, 6, 'ceil').base).toBe(1_500_001n);
  });

  it('is a no-op at the same scale', () => {
    const usdc = moneyFromDecimalString('1.5', 6, 'USDC');
    expect(rescaleMoney(usdc, 6)).toBe(usdc);
  });
});

describe('rates', () => {
  it('parses a provider rate string exactly', () => {
    const rate = rateFromDecimalString('1600.75', 'USDC', 'NGN');
    expect(rate.numerator).toBe(160_075n);
    expect(rate.denominator).toBe(100n);
    expect(rate.from).toBe('USDC');
    expect(rate.to).toBe('NGN');
  });

  it('keeps full precision on a long rate', () => {
    const rate = rateFromDecimalString('0.000000333333333333', 'WETH', 'USDC');
    expect(rate.numerator).toBe(333_333_333_333n);
    expect(rate.denominator).toBe(10n ** 18n);
  });

  it('rejects zero, negative and non-decimal rates', () => {
    expect(() => rateFromDecimalString('0', 'USDC', 'NGN')).toThrow(MoneyError);
    expect(() => rateFromDecimalString('0.00', 'USDC', 'NGN')).toThrow(MoneyError);
    expect(() => rateFromDecimalString('-1', 'USDC', 'NGN')).toThrow(MoneyError);
    expect(() => rateFromDecimalString('1e3', 'USDC', 'NGN')).toThrow(MoneyError);
  });

  it('inverts', () => {
    const rate = rateFromDecimalString('1600.75', 'USDC', 'NGN');
    const inverted = invertRate(rate);
    expect(inverted.from).toBe('NGN');
    expect(inverted.to).toBe('USDC');
    expect(invertRate(inverted)).toEqual(rate);
  });

  it('formats at a chosen precision', () => {
    const rate = rateFromDecimalString('1600.75', 'USDC', 'NGN');
    expect(formatRate(rate, 4, 'half_up')).toBe('1600.7500');
    expect(formatRate(rateFromDecimalString('1', 'USDC', 'NGN'), 0, 'half_up')).toBe('1');
  });
});

describe('applyRate', () => {
  const rate = rateFromDecimalString('1600.75', 'USDC', 'NGN');

  it('converts across scales with the named rounding', () => {
    const amount = moneyFromDecimalString('100.5', 6, 'USDC');
    // 100.5 * 1600.75 = 160875.375 NGN exactly.
    expect(formatMoney(applyRate(amount, rate, { decimals: 2 }, 'half_up'))).toBe('160875.38');
    expect(formatMoney(applyRate(amount, rate, { decimals: 2 }, 'floor'))).toBe('160875.37');
    expect(formatMoney(applyRate(amount, rate, { decimals: 3 }, 'floor'))).toBe('160875.375');
  });

  it('labels the output with the rate target asset', () => {
    const amount = moneyFromDecimalString('1', 6, 'USDC');
    expect(applyRate(amount, rate, { decimals: 2 }, 'floor').asset).toBe('NGN');
    expect(applyRate(amount, rate, { decimals: 2, asset: 'ngn' }, 'floor').asset).toBe('NGN');
  });

  it('does not round intermediate values', () => {
    // A 1e-6 USDC dust amount is worth 0.00160075 NGN; at 8 decimals that is
    // exact, which only holds if the multiply happens before the divide.
    const dust = money(1n, 6, 'USDC');
    expect(formatMoney(applyRate(dust, rate, { decimals: 8 }, 'floor'))).toBe('0.00160075');
  });

  it('round-trips through an inverted rate within one base unit', () => {
    const naira = moneyFromDecimalString('160875.38', 2, 'NGN');
    const back = applyRate(naira, invertRate(rate), { decimals: 6 }, 'floor');
    expect(formatMoney(back)).toBe('100.500003');
  });

  it('refuses a rate that does not apply to the asset', () => {
    const wrong = moneyFromDecimalString('1', 6, 'USDT');
    expect(() => applyRate(wrong, rate, { decimals: 2 }, 'floor')).toThrow(MoneyError);
  });
});

describe('fees', () => {
  it('applies basis points', () => {
    const gross = moneyFromDecimalString('1000', 2, 'USD');
    expect(formatMoney(applyBps(gross, 100, 'floor'))).toBe('10.00');
    expect(formatMoney(applyBps(gross, 0, 'floor'))).toBe('0.00');
  });

  it('rejects nonsense basis points', () => {
    const gross = moneyFromDecimalString('1000', 2, 'USD');
    expect(() => applyBps(gross, -1, 'floor')).toThrow(MoneyError);
    expect(() => applyBps(gross, 10_001, 'floor')).toThrow(MoneyError);
    expect(() => applyBps(gross, 12.5, 'floor')).toThrow(MoneyError);
  });

  it('conserves value across the split for every rounding rule', () => {
    const gross = money(12_345n, 2, 'USD');
    for (const rounding of ['floor', 'ceil', 'trunc', 'half_up'] as const) {
      for (const bps of [0, 1, 37, 100, 250, 9_999, 10_000]) {
        const split = splitFeeBps(gross, bps, rounding);
        expect(addMoney(split.fee, split.net).base).toBe(gross.base);
      }
    }
  });

  it('rounds the fee in the named direction', () => {
    const gross = money(12_345n, 2, 'USD');
    // 12345 * 37 / 10000 = 45.6765 base units.
    expect(splitFeeBps(gross, 37, 'floor').fee.base).toBe(45n);
    expect(splitFeeBps(gross, 37, 'ceil').fee.base).toBe(46n);
    expect(splitFeeBps(gross, 37, 'half_up').fee.base).toBe(46n);
  });
});

describe('equalsDecimalString', () => {
  it('treats trailing zeros as the same magnitude', () => {
    expect(equalsDecimalString('10', '10.0')).toBe(true);
    expect(equalsDecimalString('10', '10.00')).toBe(true);
    expect(equalsDecimalString('25.5', '25.50')).toBe(true);
  });

  it('rejects unequal magnitudes', () => {
    expect(equalsDecimalString('10', '10.01')).toBe(false);
    expect(equalsDecimalString('25.5', '25.51')).toBe(false);
  });

  it('compares values that Number() cannot hold exactly', () => {
    // 2^53 and 2^53+1 collapse under Number; they must stay distinct here.
    const safe = '9007199254740992';
    const unsafe = '9007199254740993';
    expect(Number(safe) === Number(unsafe)).toBe(true); // float trap
    expect(equalsDecimalString(safe, safe)).toBe(true);
    expect(equalsDecimalString(safe, unsafe)).toBe(false);
  });

  it('rejects non-decimal input rather than coercing it', () => {
    expect(equalsDecimalString('1e2', '100')).toBe(false);
    expect(equalsDecimalString('not-a-number', '0')).toBe(false);
    expect(equalsDecimalString('', '0')).toBe(false);
  });
});
