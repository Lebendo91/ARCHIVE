import type { Unit } from './units';

/** Symbols drawn as in French electronics courses (IEC 60617). */
export type SymbolKind =
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'diode'
  | 'source_step'
  | 'source_sine'
  | 'opamp'
  | 'ground';

export interface SchematicPart {
  kind: SymbolKind;
  /** Centre of the symbol. */
  x: number;
  y: number;
  /** Two-terminal symbols are drawn left to right, 60 units long; vertical ones top to bottom. */
  vertical?: boolean;
  /** Name shown with the values, for example « R1 ». */
  name?: string;
  values?: readonly { value: number; unit: Unit }[];
  label?: 'above' | 'below' | 'left' | 'right';
}

export interface SchematicSpec {
  width: number;
  height: number;
  parts: readonly SchematicPart[];
  /** Polylines between terminals. */
  wires: readonly (readonly (readonly [number, number])[])[];
  /** Node names, as in the curves. */
  nodes: readonly { name: string; x: number; y: number; anchor?: 'start' | 'middle' | 'end' }[];
  /** Junctions of three wires or more. */
  dots: readonly (readonly [number, number])[];
}
