import { useI18n } from '@/i18n';
import type { SchematicPart, SchematicSpec, SymbolKind } from './schematic';
import { formatQuantity } from './units';

/** A symbol drawn left to right, centred on (0, 0), terminals at x = ±30 (IEC 60617). */
function Symbol({ kind }: { kind: SymbolKind }) {
  switch (kind) {
    case 'resistor':
      return (
        <>
          <path d="M-30 0H-15M15 0H30" />
          <rect x={-15} y={-6} width={30} height={12} />
        </>
      );
    case 'capacitor':
      return <path d="M-30 0H-4M4 0H30M-4 -12V12M4 -12V12" />;
    case 'inductor':
      return <path d="M-30 0H-16a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0a4 4 0 0 1 8 0H30" />;
    case 'diode':
      return (
        <>
          <path d="M-30 0H-8M8 0H30M8 -9V9" />
          <path d="M-8 -9L8 0L-8 9Z" />
        </>
      );
    case 'source_step':
    case 'source_sine':
      return (
        <>
          <path d="M-30 0H-14M14 0H30" />
          <circle r={14} />
        </>
      );
    case 'opamp':
      return (
        <>
          <path d="M-25 -30V30L30 0Z" />
          <path d="M-38 -12H-25M-38 12H-25M30 0H42" />
          <path d="M-20 -12H-12M-20 12H-12M-16 8V16" />
        </>
      );
    case 'ground':
      return <path d="M0 0V8M-10 8H10M-6 12H6M-2 16H2" />;
  }
}

/** The glyph inside a source, never rotated with it: a step or a sine. */
function SourceGlyph({ kind }: { kind: SymbolKind }) {
  if (kind === 'source_step') {
    return <path d="M-7 5H-1V-5H7" />;
  }
  if (kind === 'source_sine') {
    return <path d="M-8 0c2.7-7 5.3-7 8 0s5.3 7 8 0" />;
  }
  return null;
}

function labelPosition(part: SchematicPart): {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
} {
  switch (part.label ?? 'above') {
    case 'above':
      return { x: part.x, y: part.y - 16, anchor: 'middle' };
    case 'below':
      return { x: part.x, y: part.y + 26, anchor: 'middle' };
    case 'left':
      return { x: part.x - 24, y: part.y + 4, anchor: 'end' };
    case 'right':
      return { x: part.x + 22, y: part.y + 4, anchor: 'start' };
  }
}

/** The schematic of a template circuit, with its current values. */
export function SchematicView({ spec, title }: { spec: SchematicSpec; title: string }) {
  const { locale } = useI18n();
  return (
    <svg
      viewBox={`0 0 ${String(spec.width)} ${String(spec.height)}`}
      role="img"
      aria-label={title}
      className="h-auto w-full max-w-xl text-fg-secondary"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {spec.wires.map((points, index) => (
          <polyline
            key={index}
            points={points.map(([x, y]) => `${String(x)},${String(y)}`).join(' ')}
          />
        ))}
        {spec.parts.map((part, index) => (
          <g key={index}>
            <g
              transform={`translate(${String(part.x)} ${String(part.y)}) rotate(${part.vertical ? 90 : 0})`}
            >
              <Symbol kind={part.kind} />
            </g>
            <g transform={`translate(${String(part.x)} ${String(part.y)})`}>
              <SourceGlyph kind={part.kind} />
            </g>
          </g>
        ))}
      </g>
      <g className="fill-fg-secondary">
        {spec.dots.map(([x, y], index) => (
          <circle key={index} cx={x} cy={y} r={2.5} />
        ))}
      </g>
      <g className="fill-fg text-[11px]">
        {spec.parts
          .filter((part) => part.name)
          .map((part, index) => {
            const { x, y, anchor } = labelPosition(part);
            const values = (part.values ?? [])
              .map(({ value, unit }) => formatQuantity(value, unit, locale))
              .join(', ');
            return (
              <text key={index} x={x} y={y} textAnchor={anchor}>
                {values ? `${part.name ?? ''} = ${values}` : part.name}
              </text>
            );
          })}
      </g>
      <g className="fill-fg-secondary font-mono text-[11px]">
        {spec.nodes.map((node) => (
          <text key={node.name} x={node.x} y={node.y} textAnchor={node.anchor ?? 'middle'}>
            {node.name}
          </text>
        ))}
      </g>
    </svg>
  );
}
