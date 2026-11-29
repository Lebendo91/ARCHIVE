#!/usr/bin/env python3
"""Native validation of Phase 11: the electronic simulation of the real binary, with the real simulator.

One launch under Xvfb, in a temporary data folder (`ARCHIVE_DATA_DIR`), never the user's data. The release
binary finds ngspice where the operating system does (on Linux, the `PATH`: ngspice 42 from Ubuntu in the
development container; the Windows build ships ngspice 47 next to archive.exe, and the CI tests it there).
1. The Simulation page is opened from the sidebar: the template « charge of a capacitor » is shown with its values.
2. « Run the simulation » sends the circuit to the native core, which writes the netlist, runs ngspice in a folder
   of tmp/ and reads its results: the log says the simulation of the 3 components is done, the work folder is gone,
   and the curves are drawn by the real web view.
3. The log holds no error and no Content Security Policy violation.
Screenshots go to visual-audit/native-phase11/. Prerequisites: `npm run tauri build -- --no-bundle`, ngspice on the
`PATH`, Xvfb, xdotool and ImageMagick. Exit code 0 only if every check passes.
"""

from __future__ import annotations

import importlib.util
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("phase8", ROOT / "scripts" / "validate-native-phase8.py")
assert spec is not None and spec.loader is not None
phase8 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(phase8)

OUT = ROOT / "visual-audit" / "native-phase11"
phase8.OUT = OUT
phase8.DISPLAY = ":97"
check = phase8.check
wait_for = phase8.wait_for

# Places in the 1440×900 window (the layout of the visual audit at that size).
SIDEBAR_SIMULATION = (86, 312)
RUN_BUTTON = (1073, 469)
CONTENT = (900, 600)
DONE = "simulation of 3 components done"


def simulate(session: phase8.Session) -> None:
    process = session.launch()
    try:
        session.click(SIDEBAR_SIMULATION, pause=2.0)
        session.shot("1-simulation-page")
        session.click(RUN_BUTTON)
        check(
            "the core ran ngspice and read its results",
            wait_for(lambda: DONE in session.log_text(), timeout=30),
            session.log_text()[-2000:],
        )
        time.sleep(2)  # the curves are drawn
        session.shot("2-after-run")
        # The results are below the fold: scroll the content down to the curves.
        session.run("xdotool", "mousemove", str(CONTENT[0]), str(CONTENT[1]))
        for _ in range(8):
            session.run("xdotool", "click", "5")
            time.sleep(0.15)
        time.sleep(1)
        session.shot("3-curves")
        work = session.data_dir / "tmp"
        leftovers = sorted(path.name for path in work.glob("simulation-*")) if work.exists() else []
        check("the simulation's work folder is removed", leftovers == [], leftovers)
    finally:
        session.stop(process)
    log = session.log_text()
    check("one simulation, completed", log.count(DONE) == 1, log.count(DONE))
    errors = [line for line in log.splitlines() if "[ERROR]" in line]
    check("no error in the log", not errors, errors[:3])
    check("no Content Security Policy violation reported", "CSP violation" not in log)


def main() -> int:
    if not phase8.BINARY.exists():
        print(f"Missing {phase8.BINARY}: run `npm run tauri build -- --no-bundle` first.", file=sys.stderr)
        return 2
    missing = [tool for tool in ("Xvfb", "xdotool", "import", "ngspice") if shutil.which(tool) is None]
    if missing:
        print(
            f"Missing tools: {', '.join(missing)}. On Ubuntu: apt-get install -y xvfb xdotool imagemagick ngspice",
            file=sys.stderr,
        )
        return 2
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    xvfb = subprocess.Popen(["Xvfb", phase8.DISPLAY, "-screen", "0", "1440x900x24", "-nolisten", "tcp"])
    time.sleep(2)
    workdir = pathlib.Path(tempfile.mkdtemp(prefix="archive-phase11-"))
    data_dir = workdir / "data"
    documents = workdir / "Documents"
    documents.mkdir()
    try:
        session = phase8.Session(data_dir, documents)
        simulate(session)
    finally:
        xvfb.terminate()
        if (data_dir / "logs").exists():
            shutil.copytree(data_dir / "logs", OUT / "logs", dirs_exist_ok=True)
        shutil.rmtree(workdir, ignore_errors=True)
    failed = [name for name, ok in phase8.checks if not ok]
    print(f"\n{len(phase8.checks) - len(failed)}/{len(phase8.checks)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
