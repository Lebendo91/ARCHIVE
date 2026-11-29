import { LOCALE_TAGS } from '@/i18n/format';
import type { Locale } from '@/i18n';

/** Units of the quantities of a circuit and of its results. */
export type Unit = 'Ω' | 'F' | 'H' | 'V' | 'A' | 'Hz' | 's' | 'dB' | '°';

/**
 * SI prefixes as written in electronics courses: `M` is mega and `m` milli (SPICE would read both as milli), `µ`
 * and `u` both micro.
 */
const PREFIXES: Readonly<Record<string, number>> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
};

/** Spellings of each unit a typed value may end with. */
const UNIT_SPELLINGS: Readonly<Record<Unit, readonly string[]>> = {
  Ω: ['Ω', 'ohm', 'ohms', 'Ohm', 'Ohms'],
  F: ['F'],
  H: ['H'],
  V: ['V'],
  A: ['A'],
  Hz: ['Hz', 'hz', 'HZ'],
  s: ['s'],
  dB: ['dB'],
  '°': ['°'],
};

const PREFIX_CLASS = 'pnuµμmkKMG';
/** « 4,7 kΩ », « 10µF », « 1M », « 2.2e-3 », « 100 ». */
const DECIMAL = new RegExp(
  `^\\s*([+-]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)(?:[eE][+-]?\\d+)?)\\s*([${PREFIX_CLASS}]?)\\s*(\\S*)\\s*$`,
  'u',
);
/** « 2k2 » (2,2 k), « 4n7 », « 1M5 »: the prefix as decimal point, as resistor and capacitor codes write it. */
const CODE = new RegExp(`^\\s*(\\d+)([${PREFIX_CLASS}])(\\d+)\\s*(\\S*)\\s*$`, 'u');

function withSuffix(value: number, suffix: string, unit: Unit): number | null {
  if (suffix !== '' && !UNIT_SPELLINGS[unit].includes(suffix)) {
    return null;
  }
  return Number.isFinite(value) ? value : null;
}

/** Reads a value typed by the user, in the field's unit; `null` when the text is not a value. */
export function parseQuantity(text: string, unit: Unit): number | null {
  const code = CODE.exec(text);
  if (code) {
    const [, whole = '', prefix = '', fraction = '', suffix = ''] = code;
    return withSuffix(Number(`${whole}.${fraction}`) * (PREFIXES[prefix] ?? 1), suffix, unit);
  }
  const decimal = DECIMAL.exec(text);
  if (!decimal) {
    return null;
  }
  const [, number = '', prefix = '', suffix = ''] = decimal;
  const base = Number(number.replace(',', '.'));
  // A unit made of a prefix letter alone (« 1 m » in a field of seconds) is the prefix.
  return withSuffix(base * (prefix === '' ? 1 : (PREFIXES[prefix] ?? 1)), suffix, unit);
}

const SYMBOLS: Readonly<Record<number, string>> = {
  [-12]: 'p',
  [-9]: 'n',
  [-6]: 'µ',
  [-3]: 'm',
  0: '',
  3: 'k',
  6: 'M',
  9: 'G',
};

/** Units shown without SI prefix. */
const PLAIN: ReadonlySet<Unit> = new Set<Unit>(['dB', '°']);

/** The power of 1,000 that writes `value` with one to three digits before the decimal point. */
function exponent(value: number): number {
  if (value === 0 || !Number.isFinite(value)) {
    return 0;
  }
  const power = Math.floor(Math.log10(Math.abs(value)) / 3) * 3;
  return Math.min(9, Math.max(-12, power));
}

/**
 * A quantity in engineering notation: « 4,7 kΩ », « 159 Hz »; decibels and degrees to the hundredth, without
 * prefix: « −3,01 dB », « −45° » (an angle takes no space before its degree sign).
 */
export function formatQuantity(value: number, unit: Unit, locale: Locale, digits = 3): string {
  if (PLAIN.has(unit)) {
    // A gain of -0.0002 dB reads « 0 dB », not « -0 dB ».
    const rounded = Math.round(value * 100) / 100 || 0;
    const number = new Intl.NumberFormat(LOCALE_TAGS[locale], { maximumFractionDigits: 2 }).format(
      rounded,
    );
    return unit === '°' ? `${number}°` : `${number}\u00a0${unit}`;
  }
  const power = exponent(value);
  const number = new Intl.NumberFormat(LOCALE_TAGS[locale], {
    maximumSignificantDigits: digits,
  }).format(value / 10 ** power);
  return `${number}\u00a0${SYMBOLS[power] ?? ''}${unit}`;
}

/** The scale of an axis: one prefix for all its ticks, written once in its title (« ms »). */
export interface AxisScale {
  factor: number;
  /** Prefix and unit, for example « ms » or « V ». */
  symbol: string;
}

export function axisScale(largest: number, unit: Unit): AxisScale {
  const power = PLAIN.has(unit) ? 0 : exponent(largest);
  return { factor: 10 ** power, symbol: `${SYMBOLS[power] ?? ''}${unit}` };
}

/** A number of an axis, already scaled. */
export function formatTick(value: number, locale: Locale): string {
  return new Intl.NumberFormat(LOCALE_TAGS[locale], { maximumSignificantDigits: 4 }).format(value);
}
