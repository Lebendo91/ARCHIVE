import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { formatList, useI18n } from '@/i18n';
import { cn } from '@/utils/cn';
import { decadeTicks, decimate, linearTicks, nearestIndex, niceDomain } from './chart';
import { axisScale, formatQuantity, formatTick, type Unit } from './units';

/**
 * Hues of the curves, in a fixed order (design tokens, specification §2.3). Checked with the palette validator
 * of the data visualisation guidance on the Graphite surface: colour-blind separation ΔE ≥ 10.9, normal vision
 * ≥ 17, contrast ≥ 3:1; the tokens are a little lighter than its dark band and cyan a little greyer, so every
 * curve also carries its name (legend and direct label).
 */
export type Tone = 'blue' | 'amber' | 'purple' | 'cyan';
export const TONES: readonly Tone[] = ['blue', 'amber', 'purple', 'cyan'];

const STROKE: Readonly<Record<Tone, string>> = {
  blue: 'stroke-blue',
  amber: 'stroke-amber',
  purple: 'stroke-purple',
  cyan: 'stroke-cyan',
};
const FILL: Readonly<Record<Tone, string>> = {
  blue: 'fill-blue',
  amber: 'fill-amber',
  purple: 'fill-purple',
  cyan: 'fill-cyan',
};
export const SWATCH: Readonly<Record<Tone, string>> = {
  blue: 'bg-blue',
  amber: 'bg-amber',
  purple: 'bg-purple',
  cyan: 'bg-cyan',
};

export interface Trace {
  id: string;
  label: string;
  tone: Tone;
  values: readonly number[];
}

interface OscilloscopeProps {
  title: string;
  axis: readonly number[];
  logarithmic?: boolean;
  xLabel: string;
  xUnit: Unit;
  yLabel: string;
  yUnit: Unit;
  traces: readonly Trace[];
}

const HEIGHT = 260;
const MARGIN = { top: 14, right: 104, bottom: 46, left: 66 };
/** Smallest vertical gap between two direct labels. */
const LABEL_GAP = 14;

/** The width of the chart's container, followed as the window changes. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return undefined;
    }
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width ?? 0;
      if (measured > 0) {
        setWidth(Math.round(measured));
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, width] as const;
}

function extent(traces: readonly Trace[]): [number, number] {
  let minimum = Infinity;
  let maximum = -Infinity;
  for (const trace of traces) {
    for (const value of trace.values) {
      if (Number.isFinite(value)) {
        if (value < minimum) minimum = value;
        if (value > maximum) maximum = value;
      }
    }
  }
  return minimum <= maximum ? [minimum, maximum] : [0, 1];
}

/** Curves of a simulation against time or frequency, with a crosshair that reads the values. */
export function Oscilloscope({
  title,
  axis,
  logarithmic = false,
  xLabel,
  xUnit,
  yLabel,
  yUnit,
  traces,
}: OscilloscopeProps) {
  const { t, locale } = useI18n();
  const [container, width] = useWidth(720);
  const [hovered, setHovered] = useState<number | null>(null);

  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 80);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const xMin = axis[0] ?? 0;
  const xMax = axis[axis.length - 1] ?? 1;
  const [dataMin, dataMax] = extent(traces);
  // Some room above and below the curves, without crossing zero: a curve never runs along the frame.
  const room = (dataMax - dataMin) * 0.05;
  const [yMin, yMax] = niceDomain(
    dataMin >= 0 ? Math.max(dataMin - room, 0) : dataMin - room,
    dataMax <= 0 ? Math.min(dataMax + room, 0) : dataMax + room,
  );

  const geometry = useMemo(() => {
    const logMin = Math.log10(Math.max(xMin, 1e-300));
    const logMax = Math.log10(Math.max(xMax, 1e-300));
    const toX = (value: number) =>
      MARGIN.left +
      (logarithmic
        ? ((Math.log10(Math.max(value, 1e-300)) - logMin) / (logMax - logMin || 1)) * plotWidth
        : ((value - xMin) / (xMax - xMin || 1)) * plotWidth);
    const toY = (value: number) => MARGIN.top + ((yMax - value) / (yMax - yMin || 1)) * plotHeight;
    const fromX = (pixel: number) => {
      const fraction = (pixel - MARGIN.left) / plotWidth;
      return logarithmic
        ? 10 ** (logMin + fraction * (logMax - logMin))
        : xMin + fraction * (xMax - xMin);
    };
    const xs = axis.map(toX);
    const paths = traces.map((trace) => {
      const points = decimate(xs, trace.values.map(toY), plotWidth);
      return {
        trace,
        d: points
          .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
          .join(''),
      };
    });
    // Direct labels at the end of the curves, moved apart when they would overlap.
    const labels = traces
      .map((trace) => ({ trace, y: toY(trace.values[trace.values.length - 1] ?? 0) }))
      .sort((a, b) => a.y - b.y);
    for (let index = 1; index < labels.length; index += 1) {
      const previous = labels[index - 1];
      const current = labels[index];
      if (previous && current && current.y - previous.y < LABEL_GAP) {
        current.y = previous.y + LABEL_GAP;
      }
    }
    return { toX, toY, fromX, paths, labels };
  }, [axis, traces, logarithmic, plotWidth, plotHeight, xMin, xMax, yMin, yMax]);

  const xTicks = logarithmic ? decadeTicks(xMin, xMax) : linearTicks(xMin, xMax);
  const yTicks = linearTicks(yMin, yMax);
  const xScale = axisScale(Math.max(Math.abs(xMin), Math.abs(xMax)), xUnit);
  const yScale = axisScale(Math.max(Math.abs(yMin), Math.abs(yMax)), yUnit);
  const xTitle = logarithmic ? `${xLabel} (${xUnit})` : `${xLabel} (${xScale.symbol})`;
  const yTitle = `${yLabel} (${yScale.symbol})`;

  const summary = t('simulation.chart.summary', {
    title,
    curves: formatList(
      traces.map((trace) => {
        const [low, high] = extent([trace]);
        return t('simulation.chart.range', {
          curve: trace.label,
          low: formatQuantity(low, yUnit, locale),
          high: formatQuantity(high, yUnit, locale),
        });
      }),
      locale,
    ),
  });

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const pixel = event.clientX - box.left;
    if (pixel < MARGIN.left || pixel > MARGIN.left + plotWidth || axis.length === 0) {
      setHovered(null);
      return;
    }
    setHovered(nearestIndex(axis, geometry.fromX(pixel)));
  };

  const hoveredX = hovered === null ? null : geometry.toX(axis[hovered] ?? 0);

  return (
    // Named by its title alone: the caption also holds the legend.
    <figure aria-label={title} className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-medium text-fg">{title}</span>
        <ul className="flex flex-wrap gap-4" aria-label={t('simulation.chart.legend')}>
          {traces.map((trace) => (
            <li key={trace.id} className="flex items-center gap-2 text-xs text-fg-secondary">
              <span
                aria-hidden="true"
                className={cn('h-0.5 w-4 rounded-full', SWATCH[trace.tone])}
              />
              {trace.label}
            </li>
          ))}
        </ul>
      </figcaption>
      <div ref={container} className="relative w-full">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={summary}
          className="block touch-none"
          onPointerMove={onPointerMove}
          onPointerLeave={() => {
            setHovered(null);
          }}
        >
          <g className="stroke-line-subtle" strokeWidth={1}>
            {yTicks.map((tick) => (
              <line
                key={`y${String(tick)}`}
                x1={MARGIN.left}
                x2={MARGIN.left + plotWidth}
                y1={geometry.toY(tick)}
                y2={geometry.toY(tick)}
              />
            ))}
            {xTicks.map((tick) => (
              <line
                key={`x${String(tick)}`}
                x1={geometry.toX(tick)}
                x2={geometry.toX(tick)}
                y1={MARGIN.top}
                y2={MARGIN.top + plotHeight}
              />
            ))}
          </g>
          {yMin < 0 && yMax > 0 ? (
            <line
              className="stroke-line"
              x1={MARGIN.left}
              x2={MARGIN.left + plotWidth}
              y1={geometry.toY(0)}
              y2={geometry.toY(0)}
            />
          ) : null}
          <rect
            className="fill-none stroke-line"
            x={MARGIN.left}
            y={MARGIN.top}
            width={plotWidth}
            height={plotHeight}
          />
          <g className="fill-fg-secondary text-[11px]">
            {yTicks.map((tick) => (
              <text
                key={`yl${String(tick)}`}
                x={MARGIN.left - 8}
                y={geometry.toY(tick) + 4}
                textAnchor="end"
              >
                {formatTick(tick / yScale.factor, locale)}
              </text>
            ))}
            {xTicks.map((tick) => (
              <text
                key={`xl${String(tick)}`}
                x={geometry.toX(tick)}
                y={MARGIN.top + plotHeight + 16}
                textAnchor="middle"
              >
                {logarithmic
                  ? formatQuantity(tick, xUnit, locale)
                  : formatTick(tick / xScale.factor, locale)}
              </text>
            ))}
          </g>
          <g className="fill-fg-secondary text-xs">
            <text x={MARGIN.left + plotWidth / 2} y={HEIGHT - 8} textAnchor="middle">
              {xTitle}
            </text>
            <text
              transform={`translate(16 ${String(MARGIN.top + plotHeight / 2)}) rotate(-90)`}
              textAnchor="middle"
            >
              {yTitle}
            </text>
          </g>
          {geometry.paths.map(({ trace, d }) => (
            <path
              key={trace.id}
              d={d}
              className={cn('fill-none', STROKE[trace.tone])}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {geometry.labels.map(({ trace, y }) => (
            <g key={trace.id}>
              <line
                className={STROKE[trace.tone]}
                strokeWidth={2}
                x1={MARGIN.left + plotWidth + 6}
                x2={MARGIN.left + plotWidth + 16}
                y1={y}
                y2={y}
              />
              <text
                className="fill-fg-secondary text-[11px]"
                x={MARGIN.left + plotWidth + 20}
                y={y + 4}
              >
                {trace.label}
              </text>
            </g>
          ))}
          {hovered !== null && hoveredX !== null ? (
            <g>
              <line
                className="stroke-fg-disabled"
                strokeDasharray="4 3"
                x1={hoveredX}
                x2={hoveredX}
                y1={MARGIN.top}
                y2={MARGIN.top + plotHeight}
              />
              {traces.map((trace) => (
                <circle
                  key={trace.id}
                  className={cn(FILL[trace.tone], 'stroke-graphite')}
                  strokeWidth={2}
                  r={4}
                  cx={hoveredX}
                  cy={geometry.toY(trace.values[hovered] ?? 0)}
                />
              ))}
            </g>
          ) : null}
        </svg>
        {hovered !== null && hoveredX !== null ? (
          // The readout follows the pointer only: the same values are in the summary and the table of key values.
          <div
            aria-hidden="true"
            className="pointer-events-none absolute flex min-w-36 flex-col gap-1 rounded-control border border-line bg-steel px-3 py-2 text-xs shadow-popover"
            style={
              hoveredX > width / 2
                ? { right: width - hoveredX + 12, top: MARGIN.top }
                : { left: hoveredX + 12, top: MARGIN.top }
            }
          >
            <span className="text-fg-secondary">
              {formatQuantity(axis[hovered] ?? 0, xUnit, locale, 4)}
            </span>
            {traces.map((trace) => (
              <span key={trace.id} className="flex items-center gap-2 text-fg">
                <span
                  aria-hidden="true"
                  className={cn('h-0.5 w-3 rounded-full', SWATCH[trace.tone])}
                />
                <span className="text-fg-secondary">{trace.label}</span>
                <span className="ml-auto font-medium tabular-nums">
                  {formatQuantity(trace.values[hovered] ?? 0, yUnit, locale, 4)}
                </span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </figure>
  );
}
