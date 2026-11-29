//! Writes the netlist of a validated circuit. Only element lines, one model line and one analysis line are ever
//! written: no `.control` block, no `.include`, no option, and every value is a number written here.

use std::collections::HashMap;
use std::fmt::Write as _;

use super::{Analysis, Circuit, Component, Waveform};

/// The model every diode uses: SPICE's default parameters.
const DIODE_MODEL: &str = "archive_diode";
/// Open-loop gain of the ideal operational amplifier.
const OPAMP_GAIN: f64 = 1e5;

pub(crate) struct Netlist {
    pub text: String,
    /// The simulator's lowercase name of each element → the component's name in the circuit.
    pub names: HashMap<String, String>,
}

/// A number as SPICE reads it, never with a unit suffix (SPICE would read `M` as milli).
fn number(value: f64) -> String {
    format!("{value:e}")
}

fn source(waveform: &Waveform, ac_magnitude: Option<f64>) -> String {
    let (dc, transient) = match *waveform {
        Waveform::Dc { volts } => (volts, None),
        Waveform::Pulse {
            low,
            high,
            delay,
            rise,
            fall,
            width,
            period,
        } => (
            low,
            Some(format!(
                "PULSE({} {} {} {} {} {} {})",
                number(low),
                number(high),
                number(delay),
                number(rise),
                number(fall),
                number(width),
                number(period)
            )),
        ),
        Waveform::Sine {
            offset,
            amplitude,
            frequency,
        } => (
            offset,
            Some(format!(
                "SIN({} {} {})",
                number(offset),
                number(amplitude),
                number(frequency)
            )),
        ),
    };
    let mut text = format!("DC {}", number(dc));
    if let Some(magnitude) = ac_magnitude {
        let _ = write!(text, " AC {}", number(magnitude));
    }
    if let Some(transient) = transient {
        let _ = write!(text, " {transient}");
    }
    text
}

pub(crate) fn write(circuit: &Circuit) -> Netlist {
    let mut text = String::from("* ARCHIVE\n");
    let mut names = HashMap::new();
    let mut diode = false;
    for component in &circuit.components {
        let (element, line) = match component {
            Component::Resistor { name, a, b, ohms } => {
                let element = format!("R_{name}");
                let line = format!("{element} {a} {b} {}", number(*ohms));
                (element, line)
            }
            Component::Capacitor { name, a, b, farads } => {
                let element = format!("C_{name}");
                let line = format!("{element} {a} {b} {}", number(*farads));
                (element, line)
            }
            Component::Inductor {
                name,
                a,
                b,
                henries,
            } => {
                let element = format!("L_{name}");
                let line = format!("{element} {a} {b} {}", number(*henries));
                (element, line)
            }
            Component::VoltageSource {
                name,
                plus,
                minus,
                waveform,
                ac_magnitude,
            } => {
                let element = format!("V_{name}");
                let line = format!(
                    "{element} {plus} {minus} {}",
                    source(waveform, *ac_magnitude)
                );
                (element, line)
            }
            Component::CurrentSource {
                name,
                from,
                to,
                amps,
            } => {
                let element = format!("I_{name}");
                let line = format!("{element} {from} {to} DC {}", number(*amps));
                (element, line)
            }
            Component::Diode {
                name,
                anode,
                cathode,
            } => {
                diode = true;
                let element = format!("D_{name}");
                let line = format!("{element} {anode} {cathode} {DIODE_MODEL}");
                (element, line)
            }
            Component::OpAmp {
                name,
                non_inverting,
                inverting,
                output,
            } => {
                let element = format!("E_{name}");
                let line = format!(
                    "{element} {output} 0 {non_inverting} {inverting} {}",
                    number(OPAMP_GAIN)
                );
                (element, line)
            }
        };
        text.push_str(&line);
        text.push('\n');
        let name = match component {
            Component::Resistor { name, .. }
            | Component::Capacitor { name, .. }
            | Component::Inductor { name, .. }
            | Component::VoltageSource { name, .. }
            | Component::CurrentSource { name, .. }
            | Component::Diode { name, .. }
            | Component::OpAmp { name, .. } => name.clone(),
        };
        names.insert(element.to_ascii_lowercase(), name);
    }
    if diode {
        let _ = writeln!(text, ".model {DIODE_MODEL} D");
    }
    let analysis = match circuit.analysis {
        Analysis::OperatingPoint => ".op".to_owned(),
        // The maximum internal step is the step asked for: curves keep their shape (a sine stays round).
        Analysis::Transient { step, stop } => {
            format!(".tran {} {} 0 {}", number(step), number(stop), number(step))
        }
        Analysis::Ac {
            points_per_decade,
            start,
            stop,
        } => format!(
            ".ac dec {points_per_decade} {} {}",
            number(start),
            number(stop)
        ),
    };
    text.push_str(&analysis);
    text.push_str("\n.end\n");
    Netlist { text, names }
}
