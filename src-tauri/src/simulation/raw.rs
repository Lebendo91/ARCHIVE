//! Reads the binary result file ngspice writes with `-r`: a text header (plot, flags, variables, number of
//! points), the line `Binary:`, then the values as little-endian `f64`, point by point; an AC analysis stores
//! complex values (real and imaginary parts). The file comes from our own run, but it is read with bounds all the
//! same.

const MARKER: &[u8] = b"Binary:";
const HEADER_MAX: usize = 1024 * 1024;
const VARIABLES_MAX: usize = 4_096;
const POINTS_MAX: usize = 2_000_000;

pub(crate) struct RawPlot {
    /// ngspice's names: `time` or `frequency`, then `v(node)` and `i(element)`, in lowercase.
    pub variables: Vec<String>,
    points: usize,
    complex: bool,
    data: Vec<f64>,
}

/// The values of one variable.
pub(crate) struct Column {
    /// Real values, or the magnitude of complex values.
    pub real: Vec<f64>,
    /// The phase of complex values, in degrees.
    pub phase: Option<Vec<f64>>,
}

impl RawPlot {
    /// The real parts of a variable: for the frequency of an AC analysis, whose imaginary part ngspice 47 leaves
    /// uninitialised (seen in the CI: -5.85e-274, and once large enough to give a frequency of 9e183 Hz).
    pub fn real(&self, index: usize) -> Vec<f64> {
        let count = self.variables.len();
        let stride = if self.complex { 2 } else { 1 };
        (0..self.points)
            .map(|point| self.data[(point * count + index) * stride])
            .collect()
    }

    pub fn column(&self, index: usize) -> Column {
        let count = self.variables.len();
        if self.complex {
            let mut magnitude = Vec::with_capacity(self.points);
            let mut phase = Vec::with_capacity(self.points);
            for point in 0..self.points {
                let at = (point * count + index) * 2;
                let (re, im) = (self.data[at], self.data[at + 1]);
                magnitude.push(re.hypot(im));
                phase.push(im.atan2(re).to_degrees());
            }
            Column {
                real: magnitude,
                phase: Some(phase),
            }
        } else {
            Column {
                real: (0..self.points)
                    .map(|point| self.data[point * count + index])
                    .collect(),
                phase: None,
            }
        }
    }
}

fn number(value: &str, what: &str) -> Result<usize, String> {
    value
        .trim()
        .parse()
        .map_err(|_| format!("{what} is not a number"))
}

pub(crate) fn parse(bytes: &[u8]) -> Result<RawPlot, String> {
    let marker = bytes
        .windows(MARKER.len())
        .take(HEADER_MAX)
        .position(|window| window == MARKER)
        .ok_or("no binary values")?;
    let header = std::str::from_utf8(&bytes[..marker]).map_err(|_| "the header is not text")?;
    let mut start = marker + MARKER.len();
    if bytes.get(start) == Some(&b'\r') {
        start += 1;
    }
    if bytes.get(start) != Some(&b'\n') {
        return Err("the values do not follow their header".to_owned());
    }
    start += 1;

    let mut complex = None;
    let mut count = None;
    let mut points = None;
    let mut variables = Vec::new();
    let mut listing = false;
    for line in header.lines() {
        if listing && line.starts_with(|character: char| character.is_whitespace()) {
            // "\t<index>\t<name>\t<type>[\t<attributes>]"
            let name = line
                .split_whitespace()
                .nth(1)
                .ok_or("a variable has no name")?;
            variables.push(name.to_owned());
            continue;
        }
        listing = false;
        if let Some(flags) = line.strip_prefix("Flags:") {
            complex = Some(flags.contains("complex"));
        } else if let Some(value) = line.strip_prefix("No. Variables:") {
            count = Some(number(value, "the number of variables")?);
        } else if let Some(value) = line.strip_prefix("No. Points:") {
            points = Some(number(value, "the number of points")?);
        } else if line.starts_with("Variables:") {
            listing = true;
        }
    }
    let complex = complex.ok_or("no flags")?;
    let count = count.ok_or("no number of variables")?;
    let points = points.ok_or("no number of points")?;
    if count == 0 || count > VARIABLES_MAX || count != variables.len() {
        return Err("unexpected variables".to_owned());
    }
    if points > POINTS_MAX {
        return Err("too many points".to_owned());
    }
    let needed = count
        .checked_mul(points)
        .and_then(|values| values.checked_mul(if complex { 16 } else { 8 }))
        .ok_or("too many values")?;
    let body = &bytes[start..];
    if body.len() < needed {
        return Err("the values are truncated".to_owned());
    }
    let (values, _) = body[..needed].as_chunks::<8>();
    let data = values
        .iter()
        .map(|value| f64::from_le_bytes(*value))
        .collect();
    Ok(RawPlot {
        variables,
        points,
        complex,
        data,
    })
}
