//! Runs ngspice as a separate process (ARCHITECTURE §17.2): batch mode, init files ignored (`-n`), in an empty
//! folder of its own with an emptied environment, stopped after a time limit. A crash, a hang or ngspice's fatal
//! `exit()` never reach ARCHIVE.

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::util::new_id;

/// Longest a simulation may run.
pub(crate) const TIMEOUT: Duration = Duration::from_secs(30);
/// Largest result file read (a validated circuit stays far below).
const RAW_MAX: u64 = 256 * 1024 * 1024;
/// Messages of the simulator kept to explain a failure.
const LOG_MAX: u64 = 64 * 1024;
const POLL: Duration = Duration::from_millis(15);

#[derive(Debug)]
pub(crate) enum RunError {
    /// The executable is not where it was found.
    Missing,
    TimedOut,
    Io(std::io::Error),
}

pub(crate) struct Run {
    /// Whether the simulator ended without error. It may write a result file all the same (verified: two
    /// voltage sources in parallel end with code 1 and a file of zeros): only this tells a result is valid.
    pub success: bool,
    /// The result file, if the simulator wrote one.
    pub raw: Option<Vec<u8>>,
    /// What the simulator printed.
    pub log: String,
}

/// The ngspice executable ARCHIVE runs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Engine {
    path: PathBuf,
}

/// Removes the folder of a run, whatever happens (a leftover is cleaned at the next start with `tmp/`).
struct RemoveOnDrop(PathBuf);

impl Drop for RemoveOnDrop {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_dir_all(&self.0) {
            log::warn!("the folder of a simulation could not be removed: {error}");
        }
    }
}

#[cfg(not(windows))]
fn search_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths)
        .map(|directory| directory.join(name))
        .find(|candidate| candidate.is_file())
}

fn read_bounded(path: &Path, limit: u64) -> std::io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(path)?.take(limit).read_to_end(&mut bytes)?;
    Ok(bytes)
}

impl Engine {
    pub fn at(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The simulator installed with ARCHIVE: on Windows, `ngspice.exe` next to `archive.exe`, and nothing else
    /// (no search of the `PATH`, which another program could change). Elsewhere (development, tests), `ngspice`
    /// from the `PATH`. Debug builds also accept the path given by `ARCHIVE_NGSPICE` (the tests of the CI use the
    /// build of scripts/ngspice/build-ngspice.sh).
    pub fn locate() -> Option<Self> {
        #[cfg(windows)]
        {
            let bundled = std::env::current_exe()
                .ok()
                .and_then(|executable| executable.parent().map(|folder| folder.join("ngspice.exe")))
                .filter(|path| path.is_file());
            if let Some(path) = bundled {
                return Some(Self::at(path));
            }
        }
        if cfg!(debug_assertions)
            && let Some(path) = std::env::var_os("ARCHIVE_NGSPICE")
                .map(PathBuf::from)
                .filter(|path| path.is_file())
        {
            return Some(Self::at(path));
        }
        #[cfg(not(windows))]
        {
            search_path("ngspice").map(Self::at)
        }
        #[cfg(windows)]
        {
            None
        }
    }

    /// Runs `netlist` in a new folder of `work_root`, removed afterwards.
    pub(crate) fn run(
        &self,
        netlist: &str,
        work_root: &Path,
        timeout: Duration,
    ) -> Result<Run, RunError> {
        let folder = work_root.join(format!("simulation-{}", new_id()));
        fs::create_dir_all(&folder).map_err(RunError::Io)?;
        let _remove = RemoveOnDrop(folder.clone());
        fs::write(folder.join("circuit.cir"), netlist).map_err(RunError::Io)?;
        let log = File::create(folder.join("ngspice.log")).map_err(RunError::Io)?;

        let mut command = Command::new(&self.path);
        command
            .args(["-b", "-n", "-r", "result.raw", "circuit.cir"])
            .current_dir(&folder)
            .env_clear()
            // ngspice looks for its init files (spinit, .spiceinit) in these places: the empty folder of this
            // run only, never a folder another program could write to.
            .env("SPICE_LIB_DIR", &folder)
            .env("SPICE_SCRIPTS", &folder)
            .env("HOME", &folder)
            .env("USERPROFILE", &folder)
            .env("TMP", &folder)
            .env("TEMP", &folder)
            .env("TMPDIR", &folder)
            .stdin(Stdio::null())
            .stdout(log.try_clone().map_err(RunError::Io)?)
            .stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            /// No console window flashes on the screen.
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
            if let Some(root) = std::env::var_os("SystemRoot") {
                command.env("SystemRoot", root);
            }
        }

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(RunError::Missing);
            }
            Err(error) => return Err(RunError::Io(error)),
        };
        let started = Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait().map_err(RunError::Io)? {
                break status;
            }
            if started.elapsed() >= timeout {
                // Killed and reaped before the folder is removed.
                let _ = child.kill();
                let _ = child.wait();
                return Err(RunError::TimedOut);
            }
            std::thread::sleep(POLL);
        };

        let log = read_bounded(&folder.join("ngspice.log"), LOG_MAX).map_err(RunError::Io)?;
        let raw_path = folder.join("result.raw");
        let raw = match fs::metadata(&raw_path) {
            Ok(metadata) if metadata.len() > RAW_MAX => {
                return Err(RunError::Io(std::io::Error::other(
                    "the simulator's results are too large",
                )));
            }
            Ok(metadata) if metadata.len() > 0 => Some(fs::read(&raw_path).map_err(RunError::Io)?),
            _ => None,
        };
        Ok(Run {
            success: status.success(),
            raw,
            log: String::from_utf8_lossy(&log).into_owned(),
        })
    }
}
