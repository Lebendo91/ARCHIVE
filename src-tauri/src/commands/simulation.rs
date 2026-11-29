//! Simulation commands (Phase 11, ARCHITECTURE §17): a circuit in, a result or an explained failure out.

use tauri::State;

use super::blocking;
use crate::error::AppResult;
use crate::simulation::{self, Circuit, Engine, SimulationOutcome};
use crate::state::AppState;

/// Validates the circuit, writes its netlist and runs the simulator, in a folder of `tmp/` removed afterwards.
#[tauri::command]
pub async fn simulation_run(
    state: State<'_, AppState>,
    circuit: Circuit,
) -> AppResult<SimulationOutcome> {
    let work = state.paths.tmp_dir.clone();
    blocking("simulation_run", move || {
        simulation::simulate(Engine::locate().as_ref(), &circuit, &work)
    })
    .await
}

/// Whether the simulator is installed, so that the interface says so before anything is run.
#[tauri::command]
pub async fn simulation_available() -> AppResult<bool> {
    Ok(Engine::locate().is_some())
}
