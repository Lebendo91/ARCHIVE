import { describe, expect, it } from 'vitest';
import {
  cutoffs,
  decadeTicks,
  decibels,
  decimate,
  linearTicks,
  nearestIndex,
  niceDomain,
} from './chart';

describe('chart helpers', () => {
  it('rounds the axes to readable steps', () => {
    expect(niceDomain(0.0123, 4.97)).toEqual([0, 5]);
    expect(linearTicks(0, 5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(linearTicks(-10, 10)).toEqual([-10, -5, 0, 5, 10]);
    expect(linearTicks(0, 0.005)).toEqual([0, 0.001, 0.002, 0.003, 0.004, 0.005]);
    // A flat signal still gets an axis around its value.
    const [low, high] = niceDomain(2.5, 2.5);
    expect(low).toBeLessThan(2.5);
    expect(high).toBeGreaterThan(2.5);
    expect(decadeTicks(10, 1e6)).toEqual([10, 100, 1000, 1e4, 1e5, 1e6]);
    expect(decadeTicks(150, 9000)).toEqual([1000]);
  });

  it('keeps every peak when a long trace is narrowed to the chart', () => {
    const xs = Array.from({ length: 10_000 }, (_, index) => index / 100);
    const ys = xs.map((_, index) => (index === 5_123 ? 9 : Math.sin(index / 50)));
    const points = decimate(xs, ys, 100);
    expect(points.length).toBeLessThan(500);
    expect(Math.max(...points.map(([, y]) => y))).toBe(9);
    expect(points[0]).toEqual([0, 0]);
  });

  it('finds the point under the pointer', () => {
    expect(nearestIndex([0, 1, 2, 3], 1.4)).toBe(1);
    expect(nearestIndex([0, 1, 2, 3], 1.6)).toBe(2);
    expect(nearestIndex([0, 1, 2, 3], -5)).toBe(0);
    expect(nearestIndex([0, 1, 2, 3], 9)).toBe(3);
  });

  it('finds the −3 dB frequencies of a first-order low-pass filter', () => {
    const frequencies = Array.from({ length: 401 }, (_, index) => 10 ** (1 + index / 100));
    const gains = frequencies.map((f) => decibels(1 / Math.sqrt(1 + (f / 1000) ** 2)));
    const [cutoff] = cutoffs(frequencies, gains);
    expect(cutoff).toBeCloseTo(1000, -1);
    expect(cutoffs(frequencies, gains)).toHaveLength(1);
  });
});
