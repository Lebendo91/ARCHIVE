/** Steps of a round axis: 1, 2 or 5 times a power of ten. */
function roundStep(span: number, count: number): number {
  const raw = span / Math.max(count, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  return (
    [1, 2, 5, 10].map((multiple) => multiple * power).find((step) => step >= raw) ?? 10 * power
  );
}

/** A domain widened to round bounds; a flat signal gets some room around its value. */
export function niceDomain(minimum: number, maximum: number, count = 5): [number, number] {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) {
    return [0, 1];
  }
  if (maximum - minimum < 1e-15 * Math.max(Math.abs(minimum), Math.abs(maximum), 1e-300)) {
    const room = Math.abs(minimum) > 0 ? Math.abs(minimum) * 0.1 : 1;
    return niceDomain(minimum - room, maximum + room, count);
  }
  const step = roundStep(maximum - minimum, count);
  return [Math.floor(minimum / step) * step, Math.ceil(maximum / step) * step];
}

/** Round ticks of a linear axis between `minimum` and `maximum`. */
export function linearTicks(minimum: number, maximum: number, count = 5): number[] {
  const step = roundStep(maximum - minimum, count);
  const ticks: number[] = [];
  for (let index = Math.ceil(minimum / step); index * step <= maximum + step * 1e-9; index += 1) {
    const value = index * step;
    ticks.push(Math.abs(value) < step * 1e-9 ? 0 : value);
  }
  return ticks;
}

/** The decades of a logarithmic axis between two positive values. */
export function decadeTicks(minimum: number, maximum: number): number[] {
  const ticks: number[] = [];
  for (
    let power = Math.ceil(Math.log10(minimum) - 1e-9);
    power <= Math.floor(Math.log10(maximum) + 1e-9);
    power += 1
  ) {
    ticks.push(10 ** power);
  }
  return ticks;
}

/**
 * Keeps the shape of a long trace at the chart's width: for each pixel column, the first, lowest, highest and
 * last points, so that no peak disappears.
 */
export function decimate(
  xs: readonly number[],
  ys: readonly number[],
  width: number,
): [number, number][] {
  if (xs.length <= width * 4) {
    return xs.map((x, index) => [x, ys[index] ?? 0]);
  }
  const points: [number, number][] = [];
  let column = Number.NaN;
  let bucket: [number, number][] = [];
  const flush = () => {
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    if (!first || !last) {
      return;
    }
    let low = first;
    let high = first;
    for (const point of bucket) {
      if (point[1] < low[1]) low = point;
      if (point[1] > high[1]) high = point;
    }
    const kept = [first, low, high, last].sort((a, b) => a[0] - b[0]);
    for (const point of kept) {
      if (points[points.length - 1] !== point) points.push(point);
    }
    bucket = [];
  };
  xs.forEach((x, index) => {
    const current = Math.floor(x);
    if (current !== column) {
      flush();
      column = current;
    }
    bucket.push([x, ys[index] ?? 0]);
  });
  flush();
  return points;
}

/** The index of the point of a sorted axis nearest to `value`. */
export function nearestIndex(axis: readonly number[], value: number): number {
  let low = 0;
  let high = axis.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((axis[middle] ?? 0) < value) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return Math.abs((axis[low] ?? 0) - value) <= Math.abs((axis[high] ?? 0) - value) ? low : high;
}

/** Gain in decibels of a magnitude. */
export function decibels(magnitude: number): number {
  return 20 * Math.log10(Math.max(magnitude, 1e-300));
}

/**
 * The frequencies where a gain crosses 3 dB below its maximum (the cut-off frequencies of a filter, the edges of
 * a resonance), interpolated on the logarithmic axis.
 */
export function cutoffs(frequencies: readonly number[], gains: readonly number[]): number[] {
  const peak = Math.max(...gains);
  const level = peak - 3;
  const found: number[] = [];
  for (let index = 1; index < gains.length; index += 1) {
    const before = (gains[index - 1] ?? 0) - level;
    const after = (gains[index] ?? 0) - level;
    if (before === 0 || before * after < 0) {
      const fraction = before / (before - after);
      const low = Math.log10(frequencies[index - 1] ?? 1);
      const high = Math.log10(frequencies[index] ?? 1);
      found.push(10 ** (low + fraction * (high - low)));
    }
  }
  return found;
}
