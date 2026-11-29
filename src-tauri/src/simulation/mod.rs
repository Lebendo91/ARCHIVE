//! Electronic simulation (Phase 11, ARCHITECTURE §17). A circuit is a typed structure validated here; the netlist
//! is written by this module and never received from anywhere (a netlist can run commands and read files). The
//! ngspice simulator runs as a separate process, so that a crash, a hang or its fatal `exit()` cannot affect
//! ARCHIVE.

mod engine;
mod netlist;
mod raw;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub use engine::Engine;

use crate::error::{AppError, AppResult};

/// Components in one circuit.
const COMPONENTS_MAX: usize = 200;
/// Points an analysis may ask for (time steps, or frequencies): enough for an oscilloscope, bounded for the
/// web view.
const POINTS_MAX: f64 = 20_000.0;
const NAME_MAX: usize = 16;
const NODE_MAX: usize = 24;
/// Characters of the simulator's messages kept to explain a failure.
const DETAIL_MAX: usize = 1_200;

/// The ground node of every circuit.
pub const GROUND: &str = "0";

/// One simulation at a time: rapid clicks never pile up simulator processes.
static RUNNING: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct Circuit {
    pub components: Vec<Component>,
    pub analysis: Analysis,
}

/// A component and the nodes it connects. Node `0` is the ground.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum Component {
    Resistor {
        name: String,
        a: String,
        b: String,
        ohms: f64,
    },
    Capacitor {
        name: String,
        a: String,
        b: String,
        farads: f64,
    },
    Inductor {
        name: String,
        a: String,
        b: String,
        henries: f64,
    },
    /// The voltage of `plus` with respect to `minus`. `acMagnitude`: the amplitude seen by an AC analysis.
    #[serde(rename_all = "camelCase")]
    VoltageSource {
        name: String,
        plus: String,
        minus: String,
        waveform: Waveform,
        #[serde(default)]
        #[ts(optional)]
        ac_magnitude: Option<f64>,
    },
    /// A direct current that flows through the source from `from` to `to`, and so into the circuit at `to`.
    CurrentSource {
        name: String,
        from: String,
        to: String,
        amps: f64,
    },
    /// A diode with SPICE's default model.
    Diode {
        name: String,
        anode: String,
        cathode: String,
    },
    /// An ideal operational amplifier: output = 10⁵ × (V+ − V−), with respect to the ground, without saturation.
    #[serde(rename_all = "camelCase")]
    OpAmp {
        name: String,
        non_inverting: String,
        inverting: String,
        output: String,
    },
}

#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(tag = "shape", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum Waveform {
    Dc {
        volts: f64,
    },
    /// From `low` to `high` after `delay`, for `width`, every `period` (seconds).
    Pulse {
        low: f64,
        high: f64,
        delay: f64,
        rise: f64,
        fall: f64,
        width: f64,
        period: f64,
    },
    Sine {
        offset: f64,
        amplitude: f64,
        frequency: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export)]
pub enum Analysis {
    OperatingPoint,
    /// From 0 to `stop` seconds, one point at least every `step`.
    Transient {
        step: f64,
        stop: f64,
    },
    /// From `start` to `stop` hertz, logarithmically.
    #[serde(rename_all = "camelCase")]
    Ac {
        points_per_decade: u32,
        start: f64,
        stop: f64,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Quantity {
    Voltage,
    Current,
}

/// The values of one quantity at every point of the analysis.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Signal {
    pub quantity: Quantity,
    /// The node of a voltage (with respect to the ground), or the component a current flows through, as named in
    /// the circuit.
    pub of: String,
    /// Volts or amperes; for an AC analysis, the magnitude. The current of a voltage source is positive when the
    /// source delivers it, out of its + terminal (generator convention, as in courses; SPICE counts the opposite).
    pub values: Vec<f64>,
    /// AC analysis only: the phase, in degrees.
    #[ts(optional)]
    pub phase: Option<Vec<f64>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SimulationResult {
    /// Seconds (transient analysis) or hertz (AC analysis) of each point; empty for an operating point.
    pub axis: Vec<f64>,
    pub signals: Vec<Signal>,
    /// The netlist given to the simulator, shown to the user for learning.
    pub netlist: String,
    #[ts(type = "number")]
    pub duration_ms: u64,
}

/// Why a simulation gave no result, in terms the interface explains.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum FailureReason {
    /// The simulator is not installed next to ARCHIVE.
    EngineMissing,
    /// A node has no path to the ground for direct current, or sources form a loop.
    SingularMatrix,
    /// The transient analysis could not go on (an abrupt change the simulator cannot follow).
    TimestepTooSmall,
    /// The operating point could not be found.
    NoConvergence,
    /// The simulation took longer than allowed and was stopped.
    TimedOut,
    /// The simulator stopped for another reason; `detail` has its messages.
    EngineError,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "outcome", rename_all = "snake_case")]
#[ts(export)]
pub enum SimulationOutcome {
    Completed {
        result: SimulationResult,
    },
    Failed {
        reason: FailureReason,
        /// The node the simulator points to, if any.
        #[ts(optional)]
        node: Option<String>,
        /// The component the simulator points to, if any (a voltage source in a loop of sources).
        #[ts(optional)]
        component: Option<String>,
        /// The simulator's own messages, for the curious and for support.
        detail: String,
        netlist: String,
    },
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::InvalidInput(message.into())
}

fn check_name(name: &str, names: &mut HashSet<String>) -> AppResult<()> {
    let mut characters = name.chars();
    let valid = name.len() <= NAME_MAX
        && characters
            .next()
            .is_some_and(|first| first.is_ascii_alphabetic())
        && characters.all(|character| character.is_ascii_alphanumeric() || character == '_');
    if !valid {
        return Err(invalid(
            "a component name is a letter followed by letters, digits or underscores (16 at most)",
        ));
    }
    if !names.insert(name.to_ascii_lowercase()) {
        return Err(invalid("two components have the same name"));
    }
    Ok(())
}

fn check_node(node: &str) -> AppResult<()> {
    let mut characters = node.chars();
    let valid = node == GROUND
        || (node.len() <= NODE_MAX
            && characters
                .next()
                .is_some_and(|first| first.is_ascii_lowercase())
            && characters.all(|character| {
                character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_'
            }));
    if valid {
        Ok(())
    } else {
        Err(invalid(
            "a node is 0 (the ground) or a lowercase letter followed by lowercase letters, digits or underscores",
        ))
    }
}

fn check_value(value: f64, minimum: f64, maximum: f64, what: &str) -> AppResult<()> {
    if value.is_finite() && value >= minimum && value <= maximum {
        Ok(())
    } else {
        Err(invalid(format!(
            "{what} must be between {minimum:e} and {maximum:e}"
        )))
    }
}

fn check_pair(a: &str, b: &str) -> AppResult<()> {
    check_node(a)?;
    check_node(b)?;
    if a == b {
        return Err(invalid(
            "a component cannot have both terminals on the same node",
        ));
    }
    Ok(())
}

fn check_waveform(waveform: &Waveform) -> AppResult<()> {
    const VOLTS: f64 = 1e4;
    const SECONDS: f64 = 1e4;
    match *waveform {
        Waveform::Dc { volts } => check_value(volts, -VOLTS, VOLTS, "a voltage"),
        Waveform::Pulse {
            low,
            high,
            delay,
            rise,
            fall,
            width,
            period,
        } => {
            check_value(low, -VOLTS, VOLTS, "a voltage")?;
            check_value(high, -VOLTS, VOLTS, "a voltage")?;
            check_value(delay, 0.0, SECONDS, "a delay")?;
            check_value(rise, 1e-12, SECONDS, "a rise time")?;
            check_value(fall, 1e-12, SECONDS, "a fall time")?;
            check_value(width, 1e-12, SECONDS, "a pulse width")?;
            check_value(period, 1e-12, SECONDS, "a period")
        }
        Waveform::Sine {
            offset,
            amplitude,
            frequency,
        } => {
            check_value(offset, -VOLTS, VOLTS, "an offset")?;
            check_value(amplitude, -VOLTS, VOLTS, "an amplitude")?;
            check_value(frequency, 1e-3, 1e9, "a frequency")
        }
    }
}

/// Checks a circuit before anything is written: names, nodes, values and the analysis. Nothing the user typed
/// reaches the netlist unless it matches these rules.
pub fn validate(circuit: &Circuit) -> AppResult<()> {
    if circuit.components.is_empty() || circuit.components.len() > COMPONENTS_MAX {
        return Err(invalid("a circuit has between 1 and 200 components"));
    }
    let mut names = HashSet::new();
    let mut grounded = false;
    let mut ac_source = false;
    for component in &circuit.components {
        let nodes: Vec<&str> = match component {
            Component::Resistor { name, a, b, ohms } => {
                check_name(name, &mut names)?;
                check_pair(a, b)?;
                check_value(*ohms, 1e-3, 1e12, "a resistance")?;
                vec![a, b]
            }
            Component::Capacitor { name, a, b, farads } => {
                check_name(name, &mut names)?;
                check_pair(a, b)?;
                check_value(*farads, 1e-15, 10.0, "a capacitance")?;
                vec![a, b]
            }
            Component::Inductor {
                name,
                a,
                b,
                henries,
            } => {
                check_name(name, &mut names)?;
                check_pair(a, b)?;
                check_value(*henries, 1e-12, 1e3, "an inductance")?;
                vec![a, b]
            }
            Component::VoltageSource {
                name,
                plus,
                minus,
                waveform,
                ac_magnitude,
            } => {
                check_name(name, &mut names)?;
                check_pair(plus, minus)?;
                check_waveform(waveform)?;
                if let Some(magnitude) = ac_magnitude {
                    check_value(*magnitude, 1e-9, 1e4, "an AC amplitude")?;
                    ac_source = true;
                }
                vec![plus, minus]
            }
            Component::CurrentSource {
                name,
                from,
                to,
                amps,
            } => {
                check_name(name, &mut names)?;
                check_pair(from, to)?;
                check_value(*amps, -1e3, 1e3, "a current")?;
                vec![from, to]
            }
            Component::Diode {
                name,
                anode,
                cathode,
            } => {
                check_name(name, &mut names)?;
                check_pair(anode, cathode)?;
                vec![anode, cathode]
            }
            Component::OpAmp {
                name,
                non_inverting,
                inverting,
                output,
            } => {
                check_name(name, &mut names)?;
                check_pair(non_inverting, inverting)?;
                check_node(output)?;
                if output == GROUND {
                    return Err(invalid(
                        "the output of an operational amplifier cannot be the ground",
                    ));
                }
                vec![non_inverting, inverting, output]
            }
        };
        grounded |= nodes.contains(&GROUND);
    }
    if !grounded {
        return Err(invalid("a circuit needs the ground (node 0)"));
    }
    match circuit.analysis {
        Analysis::OperatingPoint => Ok(()),
        Analysis::Transient { step, stop } => {
            check_value(stop, 1e-12, 1e4, "the duration")?;
            check_value(step, 1e-15, stop, "the time step")?;
            if stop / step > POINTS_MAX {
                return Err(invalid(
                    "a transient analysis has 20,000 time steps at most",
                ));
            }
            Ok(())
        }
        Analysis::Ac {
            points_per_decade,
            start,
            stop,
        } => {
            if !(1..=1_000).contains(&points_per_decade) {
                return Err(invalid("between 1 and 1,000 points per decade"));
            }
            check_value(start, 1e-3, 1e12, "the start frequency")?;
            check_value(stop, start * 1.000_001, 1e12, "the stop frequency")?;
            if f64::from(points_per_decade) * (stop / start).log10() > POINTS_MAX {
                return Err(invalid("an AC analysis has 20,000 points at most"));
            }
            if !ac_source {
                return Err(invalid(
                    "an AC analysis needs a voltage source with an AC amplitude",
                ));
            }
            Ok(())
        }
    }
}

/// What a « singular matrix » message points to: a node, or the branch of an element (`v_v1#branch`), as named
/// by the simulator.
fn singular_target(log: &str) -> Option<String> {
    log.lines().find_map(|line| {
        let lower = line.to_ascii_lowercase();
        let at = lower.find("check node")?;
        let target = lower[at + "check node".len()..].split_whitespace().next()?;
        Some(target.to_owned())
    })
}

/// The node or the component a failure points to, named as in the circuit.
fn pointed(log: &str, names: &HashMap<String, String>) -> (Option<String>, Option<String>) {
    match singular_target(log) {
        Some(target) => match target.strip_suffix("#branch") {
            Some(element) => (None, names.get(element).cloned()),
            None => (Some(target), None),
        },
        None => (None, None),
    }
}

/// Classifies a run that gave no result from the simulator's messages.
fn failure_reason(log: &str) -> FailureReason {
    let lower = log.to_ascii_lowercase();
    if lower.contains("singular matrix") {
        FailureReason::SingularMatrix
    } else if lower.contains("timestep too small") {
        FailureReason::TimestepTooSmall
    } else if lower.contains("no convergence")
        || lower.contains("iteration limit")
        || lower.contains("gmin stepping failed")
        || lower.contains("source stepping failed")
    {
        FailureReason::NoConvergence
    } else {
        FailureReason::EngineError
    }
}

/// The simulator's messages worth showing: errors and warnings first, at most `DETAIL_MAX` characters.
fn detail(log: &str) -> String {
    let relevant: Vec<&str> = log
        .lines()
        .map(str::trim)
        .filter(|line| {
            let lower = line.to_ascii_lowercase();
            lower.contains("error") || lower.contains("warning") || lower.contains("abort")
        })
        .collect();
    let text = if relevant.is_empty() {
        log.lines()
            .rev()
            .take(8)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        relevant.join("\n")
    };
    text.chars().take(DETAIL_MAX).collect()
}

/// The current of a voltage source as courses count it (generator convention): positive when the source delivers
/// it, out of its + terminal. SPICE counts it the other way, into the + terminal.
fn delivered(column: raw::Column) -> raw::Column {
    match column.phase {
        // AC: the same magnitude, half a turn of phase, kept within ]-180°, 180°].
        Some(phase) => raw::Column {
            real: column.real,
            phase: Some(
                phase
                    .into_iter()
                    .map(|degrees| {
                        if degrees > 0.0 {
                            degrees - 180.0
                        } else {
                            degrees + 180.0
                        }
                    })
                    .collect(),
            ),
        },
        None => raw::Column {
            real: column.real.into_iter().map(|value| -value).collect(),
            phase: None,
        },
    }
}

/// Turns the simulator's vectors into signals named as in the circuit.
fn signals(
    plot: raw::RawPlot,
    names: &HashMap<String, String>,
) -> AppResult<(Vec<f64>, Vec<Signal>)> {
    let mut axis = Vec::new();
    let mut signals = Vec::new();
    for (index, variable) in plot.variables.iter().enumerate() {
        if variable == "time" || variable == "frequency" {
            axis = plot.real(index);
            continue;
        }
        let mut values = plot.column(index);
        let (quantity, of) = if let Some(node) = variable
            .strip_prefix("v(")
            .and_then(|rest| rest.strip_suffix(')'))
        {
            (Quantity::Voltage, node.to_owned())
        } else if let Some(element) = variable
            .strip_prefix("i(")
            .and_then(|rest| rest.strip_suffix(')'))
        {
            // Currents of the sources and coils the user placed; internal ones (the amplifier) are left out.
            match names.get(element) {
                Some(name) if !element.starts_with("e_") => {
                    if element.starts_with("v_") {
                        values = delivered(values);
                    }
                    (Quantity::Current, name.clone())
                }
                _ => continue,
            }
        } else {
            continue;
        };
        signals.push(Signal {
            quantity,
            of,
            values: values.real,
            phase: values.phase,
        });
    }
    if signals.is_empty() {
        return Err(AppError::Internal(
            "the simulator returned no quantity".to_owned(),
        ));
    }
    Ok((axis, signals))
}

/// Validates the circuit, writes its netlist, runs the simulator in `work_root` and reads its results.
pub fn simulate(
    engine: Option<&Engine>,
    circuit: &Circuit,
    work_root: &Path,
) -> AppResult<SimulationOutcome> {
    validate(circuit)?;
    let netlist = netlist::write(circuit);
    let failed = |reason, (node, component), detail: String| SimulationOutcome::Failed {
        reason,
        node,
        component,
        detail,
        netlist: netlist.text.clone(),
    };
    let Some(engine) = engine else {
        return Ok(failed(
            FailureReason::EngineMissing,
            (None, None),
            String::new(),
        ));
    };
    let _turn = RUNNING.lock().unwrap_or_else(PoisonError::into_inner);
    let started = Instant::now();
    let run = match engine.run(&netlist.text, work_root, engine::TIMEOUT) {
        Ok(run) => run,
        Err(engine::RunError::Missing) => {
            return Ok(failed(
                FailureReason::EngineMissing,
                (None, None),
                String::new(),
            ));
        }
        Err(engine::RunError::TimedOut) => {
            log::warn!("simulation stopped after {:?}", engine::TIMEOUT);
            return Ok(failed(FailureReason::TimedOut, (None, None), String::new()));
        }
        Err(engine::RunError::Io(error)) => return Err(AppError::Io(error)),
    };
    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let bytes = match run.raw {
        Some(bytes) if run.success => bytes,
        _ => {
            let reason = failure_reason(&run.log);
            log::info!("simulation failed ({reason:?}) after {duration_ms} ms");
            return Ok(failed(
                reason,
                pointed(&run.log, &netlist.names),
                detail(&run.log),
            ));
        }
    };
    let plot = raw::parse(&bytes).map_err(|error| {
        AppError::Internal(format!(
            "the simulator's results could not be read: {error}"
        ))
    })?;
    let (axis, signals) = signals(plot, &netlist.names)?;
    log::info!(
        "simulation of {} components done in {duration_ms} ms ({} points)",
        circuit.components.len(),
        axis.len().max(1)
    );
    Ok(SimulationOutcome::Completed {
        result: SimulationResult {
            axis,
            signals,
            netlist: netlist.text,
            duration_ms,
        },
    })
}

#[cfg(test)]
mod tests;
