import type { Analysis } from '@/types/bindings/Analysis';
import type { Circuit } from '@/types/bindings/Circuit';
import type { Component } from '@/types/bindings/Component';
import type { FailureReason } from '@/types/bindings/FailureReason';
import type { Quantity } from '@/types/bindings/Quantity';
import type { Signal } from '@/types/bindings/Signal';
import type { SimulationOutcome } from '@/types/bindings/SimulationOutcome';
import type { SimulationResult } from '@/types/bindings/SimulationResult';
import type { Waveform } from '@/types/bindings/Waveform';
import { callCommand } from './tauri';

export type {
  Analysis,
  Circuit,
  Component,
  FailureReason,
  Quantity,
  Signal,
  SimulationOutcome,
  SimulationResult,
  Waveform,
};

/** Runs a circuit in the simulator of the native core (ngspice, in a separate process). */
export function runSimulation(circuit: Circuit): Promise<SimulationOutcome> {
  return callCommand('simulation_run', { circuit });
}

export function simulationAvailable(): Promise<boolean> {
  return callCommand('simulation_available');
}
