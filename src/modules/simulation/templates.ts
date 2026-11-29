import type { MessageKey } from '@/i18n';
import type { Circuit, Component, Waveform } from '@/services/simulation';
import type { SchematicSpec } from './schematic';
import type { Unit } from './units';

export type TemplateId =
  'rc_charge' | 'rc_low_pass' | 'rlc_series' | 'half_wave' | 'inverting_amplifier';

export const TEMPLATE_IDS: readonly TemplateId[] = [
  'rc_charge',
  'rc_low_pass',
  'rlc_series',
  'half_wave',
  'inverting_amplifier',
];

/** A value the user may change, with its bounds (those of the native core, or tighter). */
export interface Parameter {
  id: ParameterId;
  unit: Unit;
  initial: number;
  minimum: number;
  maximum: number;
}

export type ParameterId =
  'step' | 'amplitude' | 'frequency' | 'r1' | 'r2' | 'c1' | 'l1' | 'duration' | 'start' | 'stop';

export type Values = Readonly<Record<ParameterId, number>>;

/** A theoretical landmark computed from the values, to compare with the simulation. */
export interface TheoryLine {
  key: MessageKey;
  values: Readonly<Record<string, { value: number; unit?: Unit }>>;
}

export interface Template {
  id: TemplateId;
  /** Time (oscilloscope) or frequency (Bode diagram). */
  domain: 'time' | 'frequency';
  parameters: readonly Parameter[];
  build: (values: Values) => Circuit;
  /** Nodes whose voltage is shown first. */
  probes: readonly string[];
  theory: (values: Values) => readonly TheoryLine[];
  schematic: (values: Values) => SchematicSpec;
}

const GROUND = '0';
/** Points of a transient analysis: enough for smooth curves, far below the core's limit. */
const TIME_POINTS = 1_000;
/** Points per decade of an AC analysis. */
const DECADE_POINTS = 100;

function resistor(name: string, a: string, b: string, ohms: number): Component {
  return { kind: 'resistor', name, a, b, ohms };
}

function capacitor(name: string, a: string, b: string, farads: number): Component {
  return { kind: 'capacitor', name, a, b, farads };
}

function source(name: string, plus: string, waveform: Waveform, acMagnitude?: number): Component {
  return {
    kind: 'voltage_source',
    name,
    plus,
    minus: GROUND,
    waveform,
    ...(acMagnitude === undefined ? {} : { acMagnitude }),
  };
}

function transient(duration: number): Circuit['analysis'] {
  return { type: 'transient', step: duration / TIME_POINTS, stop: duration };
}

function ac(start: number, stop: number): Circuit['analysis'] {
  return { type: 'ac', pointsPerDecade: DECADE_POINTS, start, stop };
}

const R1: Parameter = { id: 'r1', unit: 'Ω', initial: 1e3, minimum: 1, maximum: 1e7 };
const C1: Parameter = { id: 'c1', unit: 'F', initial: 1e-6, minimum: 1e-12, maximum: 0.1 };
const START: Parameter = { id: 'start', unit: 'Hz', initial: 10, minimum: 0.01, maximum: 1e8 };
const STOP: Parameter = { id: 'stop', unit: 'Hz', initial: 1e6, minimum: 0.1, maximum: 1e9 };

/** The horizontal layout of an RC-like circuit: a source, a series part, a part to the ground. */
function seriesShunt(
  first: SchematicSpec['parts'][number],
  second: SchematicSpec['parts'][number],
  sourcePart: SchematicSpec['parts'][number],
): SchematicSpec {
  return {
    width: 420,
    height: 190,
    parts: [
      { ...sourcePart, x: 100, y: 100, vertical: true, label: 'left' },
      { ...first, x: 200, y: 40, label: 'above' },
      { ...second, x: 310, y: 100, vertical: true, label: 'right' },
      { kind: 'ground', x: 205, y: 160 },
    ],
    wires: [
      [
        [100, 70],
        [100, 40],
        [170, 40],
      ],
      [
        [230, 40],
        [310, 40],
        [310, 70],
      ],
      [
        [100, 130],
        [100, 160],
        [310, 160],
        [310, 130],
      ],
    ],
    nodes: [
      { name: 'in', x: 135, y: 32 },
      { name: 'out', x: 272, y: 32 },
    ],
    dots: [],
  };
}

export const TEMPLATES: Readonly<Record<TemplateId, Template>> = {
  rc_charge: {
    id: 'rc_charge',
    domain: 'time',
    parameters: [
      { id: 'step', unit: 'V', initial: 5, minimum: 0.001, maximum: 1000 },
      R1,
      C1,
      { id: 'duration', unit: 's', initial: 5e-3, minimum: 1e-9, maximum: 100 },
    ],
    build: (values) => ({
      components: [
        source('E', 'in', {
          shape: 'pulse',
          low: 0,
          high: values.step,
          delay: 0,
          // A step: a rise far shorter than the duration, never below the core's bound (1 ps).
          rise: Math.max(values.duration / 1e5, 1e-12),
          fall: Math.max(values.duration / 1e5, 1e-12),
          width: values.duration * 10,
          period: values.duration * 20,
        }),
        resistor('R1', 'in', 'out', values.r1),
        capacitor('C1', 'out', GROUND, values.c1),
      ],
      analysis: transient(values.duration),
    }),
    probes: ['in', 'out'],
    theory: (values) => {
      const tau = values.r1 * values.c1;
      return [
        {
          key: 'simulation.templates.rc_charge.theory',
          values: {
            tau: { value: tau, unit: 's' },
            charged: { value: values.step * (1 - Math.exp(-1)), unit: 'V' },
          },
        },
      ];
    },
    schematic: (values) =>
      seriesShunt(
        { kind: 'resistor', x: 0, y: 0, name: 'R1', values: [{ value: values.r1, unit: 'Ω' }] },
        { kind: 'capacitor', x: 0, y: 0, name: 'C1', values: [{ value: values.c1, unit: 'F' }] },
        { kind: 'source_step', x: 0, y: 0, name: 'E', values: [{ value: values.step, unit: 'V' }] },
      ),
  },
  rc_low_pass: {
    id: 'rc_low_pass',
    domain: 'frequency',
    parameters: [{ ...R1 }, { ...C1, initial: 100e-9 }, START, STOP],
    build: (values) => ({
      components: [
        source('Ve', 'in', { shape: 'dc', volts: 0 }, 1),
        resistor('R1', 'in', 'out', values.r1),
        capacitor('C1', 'out', GROUND, values.c1),
      ],
      analysis: ac(values.start, values.stop),
    }),
    probes: ['out'],
    theory: (values) => [
      {
        key: 'simulation.templates.rc_low_pass.theory',
        values: { cutoff: { value: 1 / (2 * Math.PI * values.r1 * values.c1), unit: 'Hz' } },
      },
    ],
    schematic: (values) =>
      seriesShunt(
        { kind: 'resistor', x: 0, y: 0, name: 'R1', values: [{ value: values.r1, unit: 'Ω' }] },
        { kind: 'capacitor', x: 0, y: 0, name: 'C1', values: [{ value: values.c1, unit: 'F' }] },
        { kind: 'source_sine', x: 0, y: 0, name: 'Ve', values: [{ value: 1, unit: 'V' }] },
      ),
  },
  rlc_series: {
    id: 'rlc_series',
    domain: 'frequency',
    parameters: [
      { ...R1, initial: 10 },
      { id: 'l1', unit: 'H', initial: 10e-3, minimum: 1e-9, maximum: 100 },
      C1,
      { ...START, initial: 100 },
      { ...STOP, initial: 1e5 },
    ],
    build: (values) => ({
      components: [
        source('Ve', 'in', { shape: 'dc', volts: 0 }, 1),
        { kind: 'inductor', name: 'L1', a: 'in', b: 'a', henries: values.l1 },
        capacitor('C1', 'a', 'out', values.c1),
        resistor('R1', 'out', GROUND, values.r1),
      ],
      analysis: ac(values.start, values.stop),
    }),
    probes: ['out'],
    theory: (values) => {
      const resonance = 1 / (2 * Math.PI * Math.sqrt(values.l1 * values.c1));
      const quality = Math.sqrt(values.l1 / values.c1) / values.r1;
      return [
        {
          key: 'simulation.templates.rlc_series.theory',
          values: {
            resonance: { value: resonance, unit: 'Hz' },
            quality: { value: quality },
            band: { value: resonance / quality, unit: 'Hz' },
          },
        },
      ];
    },
    schematic: (values) => ({
      width: 500,
      height: 190,
      parts: [
        {
          kind: 'source_sine',
          x: 100,
          y: 100,
          vertical: true,
          label: 'left',
          name: 'Ve',
          values: [{ value: 1, unit: 'V' }],
        },
        {
          kind: 'inductor',
          x: 180,
          y: 40,
          label: 'above',
          name: 'L1',
          values: [{ value: values.l1, unit: 'H' }],
        },
        {
          kind: 'capacitor',
          x: 290,
          y: 40,
          label: 'above',
          name: 'C1',
          values: [{ value: values.c1, unit: 'F' }],
        },
        {
          kind: 'resistor',
          x: 400,
          y: 100,
          vertical: true,
          label: 'right',
          name: 'R1',
          values: [{ value: values.r1, unit: 'Ω' }],
        },
        { kind: 'ground', x: 250, y: 160 },
      ],
      wires: [
        [
          [100, 70],
          [100, 40],
          [150, 40],
        ],
        [
          [210, 40],
          [260, 40],
        ],
        [
          [320, 40],
          [400, 40],
          [400, 70],
        ],
        [
          [100, 130],
          [100, 160],
          [400, 160],
          [400, 130],
        ],
      ],
      nodes: [
        { name: 'in', x: 125, y: 32 },
        { name: 'a', x: 235, y: 32 },
        { name: 'out', x: 360, y: 32 },
      ],
      dots: [],
    }),
  },
  half_wave: {
    id: 'half_wave',
    domain: 'time',
    parameters: [
      { id: 'amplitude', unit: 'V', initial: 10, minimum: 0.01, maximum: 1000 },
      { id: 'frequency', unit: 'Hz', initial: 50, minimum: 0.01, maximum: 1e7 },
      R1,
    ],
    build: (values) => ({
      components: [
        source('Ve', 'in', {
          shape: 'sine',
          offset: 0,
          amplitude: values.amplitude,
          frequency: values.frequency,
        }),
        { kind: 'diode', name: 'D1', anode: 'in', cathode: 'out' },
        resistor('R1', 'out', GROUND, values.r1),
      ],
      // Two periods.
      analysis: transient(2 / values.frequency),
    }),
    probes: ['in', 'out'],
    theory: (values) => [
      {
        key: 'simulation.templates.half_wave.theory',
        values: { peak: { value: Math.max(values.amplitude - 0.65, 0), unit: 'V' } },
      },
    ],
    schematic: (values) =>
      seriesShunt(
        { kind: 'diode', x: 0, y: 0, name: 'D1' },
        { kind: 'resistor', x: 0, y: 0, name: 'R1', values: [{ value: values.r1, unit: 'Ω' }] },
        {
          kind: 'source_sine',
          x: 0,
          y: 0,
          name: 'Ve',
          values: [
            { value: values.amplitude, unit: 'V' },
            { value: values.frequency, unit: 'Hz' },
          ],
        },
      ),
  },
  inverting_amplifier: {
    id: 'inverting_amplifier',
    domain: 'time',
    parameters: [
      { id: 'amplitude', unit: 'V', initial: 0.5, minimum: 0.001, maximum: 100 },
      { id: 'frequency', unit: 'Hz', initial: 1e3, minimum: 0.01, maximum: 1e7 },
      R1,
      { ...R1, id: 'r2', initial: 10e3 },
    ],
    build: (values) => ({
      components: [
        source('Ve', 'in', {
          shape: 'sine',
          offset: 0,
          amplitude: values.amplitude,
          frequency: values.frequency,
        }),
        resistor('R1', 'in', 'inv', values.r1),
        resistor('R2', 'inv', 'out', values.r2),
        {
          kind: 'op_amp',
          name: 'U1',
          nonInverting: GROUND,
          inverting: 'inv',
          output: 'out',
        },
      ],
      analysis: transient(2 / values.frequency),
    }),
    probes: ['in', 'out'],
    theory: (values) => {
      const gain = -values.r2 / values.r1;
      return [
        {
          key: 'simulation.templates.inverting_amplifier.theory',
          values: {
            gain: { value: gain },
            output: { value: Math.abs(gain) * values.amplitude, unit: 'V' },
          },
        },
      ];
    },
    schematic: (values) => ({
      width: 500,
      height: 220,
      parts: [
        {
          kind: 'source_sine',
          x: 100,
          y: 130,
          vertical: true,
          label: 'left',
          name: 'Ve',
          values: [
            { value: values.amplitude, unit: 'V' },
            { value: values.frequency, unit: 'Hz' },
          ],
        },
        {
          kind: 'resistor',
          x: 180,
          y: 70,
          label: 'below',
          name: 'R1',
          values: [{ value: values.r1, unit: 'Ω' }],
        },
        {
          kind: 'resistor',
          x: 310,
          y: 30,
          label: 'above',
          name: 'R2',
          values: [{ value: values.r2, unit: 'Ω' }],
        },
        { kind: 'opamp', x: 310, y: 120 },
        { kind: 'ground', x: 100, y: 175 },
        { kind: 'ground', x: 250, y: 175 },
      ],
      wires: [
        [
          [100, 100],
          [100, 70],
          [150, 70],
        ],
        [
          [210, 70],
          [250, 70],
          [250, 108],
          [272, 108],
        ],
        [
          [250, 70],
          [250, 30],
          [280, 30],
        ],
        [
          [340, 30],
          [390, 30],
          [390, 120],
        ],
        [
          [352, 120],
          [440, 120],
        ],
        [
          [272, 132],
          [250, 132],
          [250, 175],
        ],
        [
          [100, 160],
          [100, 175],
        ],
      ],
      nodes: [
        { name: 'in', x: 125, y: 62 },
        { name: 'inv', x: 232, y: 62 },
        { name: 'out', x: 445, y: 124, anchor: 'start' },
      ],
      dots: [
        [250, 70],
        [390, 120],
      ],
    }),
  },
};

export function initialValues(template: Template): Values {
  const values = {} as Record<ParameterId, number>;
  for (const parameter of template.parameters) {
    values[parameter.id] = parameter.initial;
  }
  return values;
}
