//! Simulation: validation (nothing unexpected reaches the netlist), the netlist itself, the result file, the
//! simulator process, and the fidelity of the results against their analytic solutions (ARCHITECTURE §17.3).
//!
//! The tests that run ngspice use the executable `Engine::locate` finds; with `ARCHIVE_REQUIRE_NGSPICE` set (the
//! CI), its absence fails them instead of skipping them.

use std::f64::consts::{PI, SQRT_2};
use std::time::Duration;

use super::*;

fn resistor(name: &str, a: &str, b: &str, ohms: f64) -> Component {
    Component::Resistor {
        name: name.to_owned(),
        a: a.to_owned(),
        b: b.to_owned(),
        ohms,
    }
}

fn capacitor(name: &str, a: &str, b: &str, farads: f64) -> Component {
    Component::Capacitor {
        name: name.to_owned(),
        a: a.to_owned(),
        b: b.to_owned(),
        farads,
    }
}

fn inductor(name: &str, a: &str, b: &str, henries: f64) -> Component {
    Component::Inductor {
        name: name.to_owned(),
        a: a.to_owned(),
        b: b.to_owned(),
        henries,
    }
}

fn source(name: &str, plus: &str, waveform: Waveform, ac_magnitude: Option<f64>) -> Component {
    Component::VoltageSource {
        name: name.to_owned(),
        plus: plus.to_owned(),
        minus: GROUND.to_owned(),
        waveform,
        ac_magnitude,
    }
}

fn dc(name: &str, plus: &str, volts: f64) -> Component {
    source(name, plus, Waveform::Dc { volts }, None)
}

fn step(name: &str, plus: &str, high: f64) -> Component {
    source(
        name,
        plus,
        Waveform::Pulse {
            low: 0.0,
            high,
            delay: 0.0,
            rise: 1e-9,
            fall: 1e-9,
            width: 1.0,
            period: 2.0,
        },
        None,
    )
}

fn diode(name: &str, anode: &str, cathode: &str) -> Component {
    Component::Diode {
        name: name.to_owned(),
        anode: anode.to_owned(),
        cathode: cathode.to_owned(),
    }
}

fn circuit(components: Vec<Component>, analysis: Analysis) -> Circuit {
    Circuit {
        components,
        analysis,
    }
}

fn divider() -> Circuit {
    circuit(
        vec![
            dc("V1", "in", 5.0),
            resistor("R1", "in", "out", 1e3),
            resistor("R2", "out", GROUND, 1e3),
        ],
        Analysis::OperatingPoint,
    )
}

/// The simulator, or `None` to skip a test (never in the CI, where its absence is an error).
fn engine() -> Option<Engine> {
    let found = Engine::locate();
    if found.is_none() {
        assert!(
            std::env::var_os("ARCHIVE_REQUIRE_NGSPICE").is_none(),
            "ARCHIVE_REQUIRE_NGSPICE is set but ngspice was not found"
        );
        eprintln!("ngspice not found: simulation test skipped");
    }
    found
}

fn run(engine: &Engine, circuit: &Circuit) -> SimulationResult {
    let work = tempfile::tempdir().expect("work folder");
    let outcome = simulate(Some(engine), circuit, work.path()).expect("simulation");
    assert_eq!(
        std::fs::read_dir(work.path()).expect("work folder").count(),
        0,
        "the folder of the run is removed"
    );
    match outcome {
        SimulationOutcome::Completed { result } => result,
        SimulationOutcome::Failed { reason, detail, .. } => {
            panic!("simulation failed: {reason:?}: {detail}")
        }
    }
}

fn signal<'a>(result: &'a SimulationResult, quantity: Quantity, of: &str) -> &'a Signal {
    result
        .signals
        .iter()
        .find(|signal| signal.quantity == quantity && signal.of == of)
        .unwrap_or_else(|| panic!("no {quantity:?} of {of}"))
}

/// The value of `values` at `x`, linearly interpolated on the axis.
fn at(axis: &[f64], values: &[f64], x: f64) -> f64 {
    let index = axis
        .windows(2)
        .position(|pair| pair[0] <= x && x <= pair[1])
        .unwrap_or_else(|| panic!("{x} is outside the axis"));
    let (x0, x1) = (axis[index], axis[index + 1]);
    let fraction = if x1 > x0 { (x - x0) / (x1 - x0) } else { 0.0 };
    values[index] + fraction * (values[index + 1] - values[index])
}

fn assert_close(got: f64, expected: f64, tolerance: f64, what: &str) {
    let error = ((got - expected) / expected).abs();
    assert!(
        error <= tolerance,
        "{what}: {got} instead of {expected} (relative error {error:e}, tolerance {tolerance:e})"
    );
}

// --- Validation: nothing unexpected reaches the netlist ---

#[test]
fn a_sound_circuit_is_valid() {
    validate(&divider()).expect("valid");
}

#[test]
fn names_and_nodes_cannot_carry_netlist_text() {
    // Each of these would add a line or a command to a netlist written naively.
    for node in [
        "out\n.control",
        "out shell",
        ".include",
        "out;",
        "OUT",
        "1abc",
        "",
        &"n".repeat(25),
    ] {
        let mut attempt = divider();
        attempt.components[1] = resistor("R1", "in", node, 1e3);
        assert!(validate(&attempt).is_err(), "node {node:?} accepted");
    }
    for name in ["R1 x", "R1\nshell", "1R", "", "R-1", &"R".repeat(17)] {
        let mut attempt = divider();
        attempt.components[1] = resistor(name, "in", "out", 1e3);
        assert!(validate(&attempt).is_err(), "name {name:?} accepted");
    }
}

#[test]
fn values_out_of_bounds_or_not_finite_are_refused() {
    for ohms in [0.0, -1.0, f64::NAN, f64::INFINITY, 1e13] {
        let mut attempt = divider();
        attempt.components[1] = resistor("R1", "in", "out", ohms);
        assert!(validate(&attempt).is_err(), "{ohms} Ω accepted");
    }
}

#[test]
fn a_circuit_needs_the_ground_unique_names_and_distinct_terminals() {
    let floating = circuit(
        vec![
            Component::VoltageSource {
                name: "V1".to_owned(),
                plus: "a".to_owned(),
                minus: "b".to_owned(),
                waveform: Waveform::Dc { volts: 5.0 },
                ac_magnitude: None,
            },
            resistor("R1", "a", "b", 1e3),
        ],
        Analysis::OperatingPoint,
    );
    assert!(validate(&floating).is_err(), "no ground");
    let mut twice = divider();
    twice.components[2] = resistor("r1", "out", GROUND, 1e3);
    assert!(validate(&twice).is_err(), "same name, other case");
    let mut shorted = divider();
    shorted.components[1] = resistor("R1", "out", "out", 1e3);
    assert!(validate(&shorted).is_err(), "both terminals on one node");
    assert!(validate(&circuit(Vec::new(), Analysis::OperatingPoint)).is_err());
}

#[test]
fn analyses_are_bounded() {
    let transient =
        |step: f64, stop: f64| circuit(divider().components, Analysis::Transient { step, stop });
    validate(&transient(1e-6, 1e-3)).expect("1,000 steps");
    assert!(validate(&transient(1e-9, 1.0)).is_err(), "a billion steps");
    assert!(
        validate(&transient(1e-3, 1e-6)).is_err(),
        "step longer than the duration"
    );
    let ac = Analysis::Ac {
        points_per_decade: 10,
        start: 10.0,
        stop: 1e5,
    };
    assert!(
        validate(&circuit(divider().components, ac.clone())).is_err(),
        "an AC analysis without an AC source"
    );
    let mut with_ac = divider();
    with_ac.components[0] = source("V1", "in", Waveform::Dc { volts: 0.0 }, Some(1.0));
    with_ac.analysis = ac;
    validate(&with_ac).expect("AC source");
}

// --- The netlist ---

#[test]
fn the_netlist_is_written_from_the_structure_only() {
    let filter = circuit(
        vec![
            source(
                "Vin",
                "in",
                Waveform::Sine {
                    offset: 0.0,
                    amplitude: 1.0,
                    frequency: 1e3,
                },
                Some(1.0),
            ),
            resistor("R1", "in", "out", 4.7e3),
            capacitor("C1", "out", GROUND, 33e-9),
            inductor("L1", "out", "x", 1e-3),
            diode("D1", "x", GROUND),
            Component::CurrentSource {
                name: "I1".to_owned(),
                from: GROUND.to_owned(),
                to: "x".to_owned(),
                amps: 1e-3,
            },
            Component::OpAmp {
                name: "U1".to_owned(),
                non_inverting: "out".to_owned(),
                inverting: "y".to_owned(),
                output: "y".to_owned(),
            },
        ],
        Analysis::Ac {
            points_per_decade: 20,
            start: 10.0,
            stop: 1e6,
        },
    );
    validate(&filter).expect("valid");
    let netlist = netlist::write(&filter);
    assert_eq!(
        netlist.text,
        "* ARCHIVE\n\
         V_Vin in 0 DC 0e0 AC 1e0 SIN(0e0 1e0 1e3)\n\
         R_R1 in out 4.7e3\n\
         C_C1 out 0 3.3e-8\n\
         L_L1 out x 1e-3\n\
         D_D1 x 0 archive_diode\n\
         I_I1 0 x DC 1e-3\n\
         E_U1 y 0 out y 1e5\n\
         .model archive_diode D\n\
         .ac dec 20 1e1 1e6\n\
         .end\n"
    );
    assert_eq!(netlist.names.get("v_vin").map(String::as_str), Some("Vin"));
    assert_eq!(netlist.names.get("l_l1").map(String::as_str), Some("L1"));
    // A value is always a plain number: « 1 M » typed by a student never becomes SPICE's milli.
    let mega = netlist::write(&circuit(
        vec![dc("V1", "in", 1.0), resistor("R1", "in", GROUND, 1e6)],
        Analysis::Transient {
            step: 1e-6,
            stop: 1e-3,
        },
    ));
    assert!(mega.text.contains("R_R1 in 0 1e6\n"), "{}", mega.text);
    assert!(
        mega.text.contains(".tran 1e-6 1e-3 0 1e-6\n"),
        "{}",
        mega.text
    );
}

// --- The result file ---

fn raw_file(flags: &str, variables: &[&str], values: &[f64]) -> Vec<u8> {
    let points = values.len() / variables.len() / if flags == "complex" { 2 } else { 1 };
    let mut header = format!(
        "Title: * archive\nDate: today\nPlotname: Test\nFlags: {flags}\nNo. Variables: {}\nNo. Points: {points}     \nVariables:\n",
        variables.len()
    );
    for (index, variable) in variables.iter().enumerate() {
        header.push_str(&format!("\t{index}\t{variable}\tvoltage\n"));
    }
    header.push_str("Binary:\n");
    let mut bytes = header.into_bytes();
    for value in values {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

#[test]
fn result_files_are_read_with_their_bounds() {
    let plot = raw::parse(&raw_file(
        "real",
        &["time", "v(out)"],
        &[0.0, 1.0, 1e-3, 2.0],
    ))
    .expect("parsed");
    assert_eq!(plot.variables, ["time", "v(out)"]);
    assert_eq!(plot.column(1).real, [1.0, 2.0]);
    // Complex values: magnitude and phase.
    let plot = raw::parse(&raw_file(
        "complex",
        &["frequency", "v(out)"],
        &[100.0, 0.0, 0.0, 1.0],
    ))
    .expect("parsed");
    let column = plot.column(1);
    assert_eq!(column.real, [1.0]);
    assert_eq!(column.phase, Some(vec![90.0]));
    // The frequency is real: ngspice 47 leaves garbage in its imaginary part, which must not change the axis.
    let plot = raw::parse(&raw_file(
        "complex",
        &["frequency", "v(out)"],
        &[100.0, 8.967e183, 0.5, 0.0, 1000.0, -5.85e-274, 0.25, 0.0],
    ))
    .expect("parsed");
    assert_eq!(plot.real(0), [100.0, 1000.0]);
    assert_eq!(plot.column(1).real, [0.5, 0.25]);
    // Truncated values, or a header without values, are refused.
    let mut truncated = raw_file("real", &["time", "v(out)"], &[0.0, 1.0, 1e-3, 2.0]);
    truncated.truncate(truncated.len() - 4);
    assert!(raw::parse(&truncated).is_err());
    assert!(raw::parse(b"Title: x\nFlags: real\n").is_err());
}

#[test]
fn signals_are_named_as_in_the_circuit_and_sources_deliver_their_current() {
    let names: HashMap<String, String> = [("v_e", "E"), ("l_l1", "L1"), ("e_u1", "U1")]
        .into_iter()
        .map(|(element, name)| (element.to_owned(), name.to_owned()))
        .collect();
    // Transient: SPICE's -2 mA into the source's + terminal is 2 mA delivered; a coil keeps its sign; the
    // amplifier's internal source is left out.
    let plot = raw::parse(&raw_file(
        "real",
        &["time", "v(out)", "i(v_e)", "i(l_l1)", "i(e_u1)"],
        &[0.0, 1.0, -2e-3, 1e-3, 5.0, 1e-3, 2.0, -1e-3, -3e-3, 6.0],
    ))
    .expect("parsed");
    let (axis, found) = signals(plot, &names).expect("signals");
    assert_eq!(axis, [0.0, 1e-3]);
    let described: Vec<(Quantity, &str, &[f64])> = found
        .iter()
        .map(|signal| {
            (
                signal.quantity,
                signal.of.as_str(),
                signal.values.as_slice(),
            )
        })
        .collect();
    assert_eq!(
        described,
        [
            (Quantity::Voltage, "out", &[1.0, 2.0][..]),
            (Quantity::Current, "E", &[2e-3, 1e-3][..]),
            (Quantity::Current, "L1", &[1e-3, -3e-3][..]),
        ]
    );
    // AC: the same magnitude, the phase turned by half a turn and kept within ]-180°, 180°].
    let plot = raw::parse(&raw_file(
        "complex",
        &["frequency", "i(v_e)"],
        &[100.0, 0.0, 0.0, -1.0, 1000.0, 0.0, -1.0, 0.0],
    ))
    .expect("parsed");
    let (_, found) = signals(plot, &names).expect("signals");
    let current = &found[0];
    assert_eq!(current.values, [1.0, 1.0]);
    assert_eq!(current.phase, Some(vec![90.0, 0.0]));
}

#[test]
fn simulator_messages_are_classified() {
    let singular = "Warning: singular matrix:  check node out\nError: no convergence";
    assert_eq!(failure_reason(singular), FailureReason::SingularMatrix);
    let names = HashMap::from([("v_v1".to_owned(), "V1".to_owned())]);
    assert_eq!(pointed(singular, &names), (Some("out".to_owned()), None));
    assert_eq!(
        pointed("Warning: singular matrix:  check node v_v1#branch", &names),
        (None, Some("V1".to_owned()))
    );
    assert_eq!(
        failure_reason("doAnalyses: TRAN:  Timestep too small; time = 1e-9"),
        FailureReason::TimestepTooSmall
    );
    assert_eq!(
        failure_reason("Note: gmin stepping failed"),
        FailureReason::NoConvergence
    );
    assert_eq!(failure_reason("something else"), FailureReason::EngineError);
}

// --- The simulator process ---

#[test]
fn a_missing_simulator_is_reported_not_raised() {
    let work = tempfile::tempdir().expect("work folder");
    let missing = Engine::at(work.path().join("no-ngspice-here"));
    let outcome = simulate(Some(&missing), &divider(), work.path()).expect("outcome");
    assert!(matches!(
        outcome,
        SimulationOutcome::Failed {
            reason: FailureReason::EngineMissing,
            ..
        }
    ));
    let outcome = simulate(None, &divider(), work.path()).expect("outcome");
    assert!(matches!(
        outcome,
        SimulationOutcome::Failed {
            reason: FailureReason::EngineMissing,
            ..
        }
    ));
}

#[test]
fn a_simulation_that_runs_too_long_is_stopped_and_cleaned() {
    let Some(engine) = engine() else { return };
    let work = tempfile::tempdir().expect("work folder");
    // Ten thousand billion internal steps (at most 1 ps each over 10 s), with only ten thousand output points:
    // only a test can write this netlist (validation refuses it). With an output step of 1 ps (1e13 points, more
    // than the `int` ngspice counts time points in, dctran.c), ngspice 47 on Windows ended at once (seen in the CI).
    let endless =
        "* endless\nV1 in 0 1\nR1 in out 1e3\nC1 out 0 1e-6\n.tran 1e-3 10 0 1e-12\n.end\n";
    let started = std::time::Instant::now();
    let error = match engine.run(endless, work.path(), Duration::from_secs(1)) {
        Err(error) => error,
        Ok(run) => panic!(
            "the simulation ended by itself (success: {}):\n{}",
            run.success, run.log
        ),
    };
    assert!(matches!(error, engine::RunError::TimedOut), "{error:?}");
    assert!(started.elapsed() < Duration::from_secs(10));
    assert_eq!(
        std::fs::read_dir(work.path()).expect("work folder").count(),
        0
    );
}

#[test]
fn sources_in_conflict_are_explained_even_with_a_result_file() {
    let Some(engine) = engine() else { return };
    // Two sources impose 5 V and 3 V on the same node: ngspice ends with an error code, yet writes a result file
    // (of zeros), which must not be shown.
    let conflict = circuit(
        vec![
            dc("V1", "in", 5.0),
            dc("V2", "in", 3.0),
            resistor("R1", "in", GROUND, 1e3),
        ],
        Analysis::OperatingPoint,
    );
    let work = tempfile::tempdir().expect("work folder");
    match simulate(Some(&engine), &conflict, work.path()).expect("outcome") {
        SimulationOutcome::Failed {
            reason,
            component,
            netlist,
            ..
        } => {
            assert_eq!(reason, FailureReason::SingularMatrix);
            assert!(
                matches!(component.as_deref(), Some("V1" | "V2")),
                "{component:?}"
            );
            assert!(netlist.contains("V_V2 in 0 DC 3e0"));
        }
        SimulationOutcome::Completed { result } => {
            panic!("sources in conflict were simulated: {result:?}")
        }
    }
}

// --- Fidelity against analytic solutions (task 11.4) ---

#[test]
fn a_voltage_divider_and_the_source_current() {
    let Some(engine) = engine() else { return };
    let result = run(&engine, &divider());
    assert!(result.axis.is_empty());
    assert_close(
        signal(&result, Quantity::Voltage, "out").values[0],
        2.5,
        1e-9,
        "V(out)",
    );
    // The source delivers 2.5 mA (generator convention; ngspice itself reports -2.5 mA, counted into its + terminal).
    assert_close(
        signal(&result, Quantity::Current, "V1").values[0],
        2.5e-3,
        1e-9,
        "I(V1)",
    );
}

#[test]
fn an_rc_charge_follows_its_exponential() {
    let Some(engine) = engine() else { return };
    let tau = 1e3 * 1e-6;
    let result = run(
        &engine,
        &circuit(
            vec![
                step("V1", "in", 5.0),
                resistor("R1", "in", "out", 1e3),
                capacitor("C1", "out", GROUND, 1e-6),
            ],
            Analysis::Transient {
                step: 1e-5,
                stop: 5e-3,
            },
        ),
    );
    let out = &signal(&result, Quantity::Voltage, "out").values;
    for t in [0.5e-3, 1e-3, 2e-3, 3e-3, 5e-3] {
        assert_close(
            at(&result.axis, out, t),
            5.0 * (1.0 - (-t / tau).exp()),
            1e-3,
            &format!("V(out) at {t} s"),
        );
    }
}

#[test]
fn an_rl_current_rises_with_its_time_constant() {
    let Some(engine) = engine() else { return };
    let (r, l) = (100.0, 10e-3);
    let tau = l / r;
    let result = run(
        &engine,
        &circuit(
            vec![
                step("V1", "in", 5.0),
                resistor("R1", "in", "x", r),
                inductor("L1", "x", GROUND, l),
            ],
            Analysis::Transient {
                step: 1e-6,
                stop: 5e-4,
            },
        ),
    );
    let current = &signal(&result, Quantity::Current, "L1").values;
    for t in [1e-4, 2e-4, 4e-4] {
        assert_close(
            at(&result.axis, current, t),
            5.0 / r * (1.0 - (-t / tau).exp()),
            5e-3,
            &format!("I(L1) at {t} s"),
        );
    }
}

#[test]
fn an_rc_low_pass_filter_has_its_bode_diagram() {
    let Some(engine) = engine() else { return };
    let (r, cutoff) = (1e3, 1e3);
    let c = 1.0 / (2.0 * PI * r * cutoff);
    let result = run(
        &engine,
        &circuit(
            vec![
                source("V1", "in", Waveform::Dc { volts: 0.0 }, Some(1.0)),
                resistor("R1", "in", "out", r),
                capacitor("C1", "out", GROUND, c),
            ],
            Analysis::Ac {
                points_per_decade: 50,
                start: 10.0,
                stop: 1e5,
            },
        ),
    );
    let out = signal(&result, Quantity::Voltage, "out");
    let phase = out.phase.as_ref().expect("phase");
    for (index, &f) in result.axis.iter().enumerate() {
        let ratio = f / cutoff;
        assert_close(
            out.values[index],
            1.0 / (1.0 + ratio * ratio).sqrt(),
            1e-6,
            &format!("|H| at {f} Hz"),
        );
        assert!(
            (phase[index] + ratio.atan().to_degrees()).abs() < 1e-4,
            "phase at {f} Hz: {}",
            phase[index]
        );
    }
    // At the cut-off frequency: −3 dB and −45°.
    let gain = at(&result.axis, &out.values, cutoff);
    assert!((20.0 * gain.log10() + 3.0103).abs() < 1e-3, "{gain}");
    assert!((at(&result.axis, phase, cutoff) + 45.0).abs() < 0.05);
    assert_close(gain, 1.0 / SQRT_2, 1e-4, "gain at fc");
}

#[test]
fn a_series_rlc_circuit_resonates_where_expected() {
    let Some(engine) = engine() else { return };
    let (r, l, c): (f64, f64, f64) = (10.0, 10e-3, 1e-6);
    let resonance = 1.0 / (2.0 * PI * (l * c).sqrt());
    let result = run(
        &engine,
        &circuit(
            vec![
                source("V1", "in", Waveform::Dc { volts: 0.0 }, Some(1.0)),
                inductor("L1", "in", "a", l),
                capacitor("C1", "a", "b", c),
                resistor("R1", "b", GROUND, r),
            ],
            Analysis::Ac {
                points_per_decade: 200,
                start: 100.0,
                stop: 1e5,
            },
        ),
    );
    let out = &signal(&result, Quantity::Voltage, "b").values;
    for (index, &f) in result.axis.iter().enumerate() {
        let omega = 2.0 * PI * f;
        let reactance = omega * l - 1.0 / (omega * c);
        assert_close(
            out[index],
            r / (r * r + reactance * reactance).sqrt(),
            1e-6,
            &format!("|H| at {f} Hz"),
        );
    }
    let peak = out
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map(|(index, _)| result.axis[index])
        .expect("peak");
    assert!(
        (peak / resonance - 1.0).abs() < 0.012,
        "peak at {peak} Hz, resonance at {resonance} Hz"
    );
}

#[test]
fn a_diode_follows_shockley_s_law() {
    let Some(engine) = engine() else { return };
    let result = run(
        &engine,
        &circuit(
            vec![
                dc("V1", "in", 5.0),
                resistor("R1", "in", "a", 1e3),
                diode("D1", "a", GROUND),
            ],
            Analysis::OperatingPoint,
        ),
    );
    let vd = signal(&result, Quantity::Voltage, "a").values[0];
    let current = (5.0 - vd) / 1e3;
    // SPICE's default diode: IS = 1e-14 A, N = 1, at 27 °C.
    let thermal = 1.380_649e-23 * 300.15 / 1.602_176_634e-19;
    let expected = thermal * (current / 1e-14 + 1.0).ln();
    assert!(
        (vd - expected).abs() < 1e-4,
        "Vd = {vd} V, Shockley gives {expected} V at {current} A"
    );
    assert!((0.6..0.8).contains(&vd), "{vd}");
}

#[test]
fn an_inverting_amplifier_has_its_gain() {
    let Some(engine) = engine() else { return };
    let (r1, r2) = (1e3, 10e3);
    let result = run(
        &engine,
        &circuit(
            vec![
                dc("V1", "in", 0.5),
                resistor("R1", "in", "minus", r1),
                resistor("R2", "minus", "out", r2),
                Component::OpAmp {
                    name: "U1".to_owned(),
                    non_inverting: GROUND.to_owned(),
                    inverting: "minus".to_owned(),
                    output: "out".to_owned(),
                },
            ],
            Analysis::OperatingPoint,
        ),
    );
    // Finite gain A = 10⁵: G = −(R2/R1) / (1 + (1 + R2/R1) / A).
    let gain = -(r2 / r1) / (1.0 + (1.0 + r2 / r1) / 1e5);
    assert_close(
        signal(&result, Quantity::Voltage, "out").values[0],
        0.5 * gain,
        1e-9,
        "V(out)",
    );
    assert!(
        result.signals.iter().all(|signal| signal.of != "U1"),
        "the amplifier's internal current is not shown"
    );
}

#[test]
fn a_half_wave_rectifier_keeps_the_positive_half() {
    let Some(engine) = engine() else { return };
    let result = run(
        &engine,
        &circuit(
            vec![
                source(
                    "V1",
                    "in",
                    Waveform::Sine {
                        offset: 0.0,
                        amplitude: 10.0,
                        frequency: 50.0,
                    },
                    None,
                ),
                diode("D1", "in", "out"),
                resistor("R1", "out", GROUND, 1e3),
            ],
            Analysis::Transient {
                step: 2e-5,
                stop: 40e-3,
            },
        ),
    );
    let out = &signal(&result, Quantity::Voltage, "out").values;
    let input = &signal(&result, Quantity::Voltage, "in").values;
    let maximum = out.iter().copied().fold(f64::MIN, f64::max);
    let minimum = out.iter().copied().fold(f64::MAX, f64::min);
    assert!((9.2..9.5).contains(&maximum), "peak {maximum} V");
    assert!(minimum > -1e-3, "negative half let through: {minimum} V");
    // At the peak the diode drops what Shockley's law gives for the current then.
    let peak = out
        .iter()
        .position(|&value| value == maximum)
        .expect("peak");
    let current = out[peak] / 1e3;
    let thermal = 1.380_649e-23 * 300.15 / 1.602_176_634e-19;
    let drop = input[peak] - out[peak];
    assert!(
        (drop - thermal * (current / 1e-14 + 1.0).ln()).abs() < 2e-3,
        "drop {drop} V at {current} A"
    );
}
