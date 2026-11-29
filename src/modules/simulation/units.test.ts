import { describe, expect, it } from 'vitest';
import { axisScale, formatQuantity, parseQuantity } from './units';

describe('values typed in engineering notation', () => {
  it('reads the prefixes as electronics courses write them: M is mega, m is milli', () => {
    expect(parseQuantity('1M', 'Ω')).toBe(1e6);
    expect(parseQuantity('1 MΩ', 'Ω')).toBe(1e6);
    expect(parseQuantity('1m', 's')).toBe(1e-3);
    expect(parseQuantity('5 ms', 's')).toBeCloseTo(5e-3, 15);
    expect(parseQuantity('4,7k', 'Ω')).toBeCloseTo(4700, 9);
    expect(parseQuantity('4.7 kOhm', 'Ω')).toBeCloseTo(4700, 9);
    expect(parseQuantity('10µF', 'F')).toBeCloseTo(1e-5, 18);
    expect(parseQuantity('10 uF', 'F')).toBeCloseTo(1e-5, 18);
    expect(parseQuantity('100n', 'F')).toBeCloseTo(1e-7, 18);
    expect(parseQuantity('2.2e-3', 'H')).toBeCloseTo(2.2e-3, 15);
    expect(parseQuantity('1 kHz', 'Hz')).toBe(1e3);
    expect(parseQuantity('-5 V', 'V')).toBe(-5);
    expect(parseQuantity('100', 'Ω')).toBe(100);
  });

  it('reads component codes such as 2k2 and 4n7', () => {
    expect(parseQuantity('2k2', 'Ω')).toBeCloseTo(2200, 9);
    expect(parseQuantity('4n7', 'F')).toBeCloseTo(4.7e-9, 18);
    expect(parseQuantity('1M5', 'Ω')).toBeCloseTo(1.5e6, 6);
  });

  it('refuses what is not a value of the field', () => {
    for (const text of ['', 'abc', '1 V', '1x', '1..2', 'k', '1 meg']) {
      expect(parseQuantity(text, 'Ω'), text).toBeNull();
    }
  });

  it('writes values with the prefix that fits, in each language', () => {
    expect(formatQuantity(4700, 'Ω', 'fr')).toBe('4,7\u00a0kΩ');
    expect(formatQuantity(4700, 'Ω', 'en')).toBe('4.7\u00a0kΩ');
    expect(formatQuantity(1e-6, 'F', 'fr')).toBe('1\u00a0µF');
    expect(formatQuantity(1591.549, 'Hz', 'fr')).toBe('1,59\u00a0kHz');
    expect(formatQuantity(0.0025, 'A', 'fr')).toBe('2,5\u00a0mA');
    expect(formatQuantity(-3.0103, 'dB', 'fr')).toBe('-3,01\u00a0dB');
    expect(formatQuantity(-0.000171, 'dB', 'fr')).toBe('0\u00a0dB');
    expect(formatQuantity(-45.0001, '°', 'fr')).toBe('-45°');
    expect(formatQuantity(60.126, 'dB', 'en')).toBe('60.13\u00a0dB');
    expect(formatQuantity(0, 'V', 'fr')).toBe('0\u00a0V');
  });

  it('gives an axis one prefix for all its ticks', () => {
    expect(axisScale(5e-3, 's')).toEqual({ factor: 1e-3, symbol: 'ms' });
    expect(axisScale(4.97, 'V')).toEqual({ factor: 1, symbol: 'V' });
    expect(axisScale(-45, '°')).toEqual({ factor: 1, symbol: '°' });
  });
});
