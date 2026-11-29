#!/usr/bin/env python3
"""Native measure of Phase 10: how fast the production binary opens a large knowledge base, and how much memory
it uses (the core and the processes of its web view), page after page.

1. The corpus of `perf::operations_of_phase_10_on_a_generated_corpus` (2,000 documents with their managed copies,
   3,000 notes) is written into a temporary data folder (`ARCHIVE_PERF_KEEP`), never the user's data.
2. The binary is launched on it under Xvfb: time until its window appears, then the resident memory (VmRSS) of
   the process and of every process it started, after each page opened (overview, Library, Notes, search, graph,
   Settings › Storage), and while the memory engine processes the 5,000 items in the background, until it is done.

With `--empty`, the same measure on an empty knowledge base, for comparison. Then the pages are visited again five
times: memory that kept growing from one round to the next would be a leak.

Figures depend on the machine; they are indicative and printed as a table. Prerequisites:
`npm run tauri build -- --no-bundle`, Xvfb and xdotool. Exit code 0 if the measure ran to its end.
"""

from __future__ import annotations

import importlib.util
import os
import pathlib
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("phase8", ROOT / "scripts" / "validate-native-phase8.py")
assert spec is not None and spec.loader is not None
phase8 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(phase8)

OUT = ROOT / "visual-audit" / "native-phase10-measure"
phase8.OUT = OUT
phase8.DISPLAY = ":99"

SIDEBAR_LIBRARY = (92, 132)
SIDEBAR_NOTES = (72, 168)
SIDEBAR_GRAPH = (134, 204)
SIDEBAR_SETTINGS = (89, 780)
SETTINGS_STORAGE = (349, 180)


def descendants(pid: int) -> list[int]:
    """The process and every process it started, at any depth."""
    children: dict[int, list[int]] = {}
    for entry in pathlib.Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            fields = (entry / "stat").read_text().rsplit(")", 1)[1].split()
        except OSError:
            continue
        children.setdefault(int(fields[1]), []).append(int(entry.name))
    found, queue = [], [pid]
    while queue:
        current = queue.pop()
        found.append(current)
        queue.extend(children.get(current, []))
    return found


def resident_megabytes(pid: int) -> tuple[float, dict[str, float]]:
    """Total VmRSS of the process tree, and by process name."""
    by_name: dict[str, float] = {}
    for process in descendants(pid):
        try:
            status = pathlib.Path(f"/proc/{process}/status").read_text()
        except OSError:
            continue
        name = next((line.split()[1] for line in status.splitlines() if line.startswith("Name:")), "?")
        rss = next((int(line.split()[1]) for line in status.splitlines() if line.startswith("VmRSS:")), 0)
        by_name[name] = by_name.get(name, 0.0) + rss / 1024
    return sum(by_name.values()), by_name


def pending_jobs(data_dir: pathlib.Path) -> int:
    with sqlite3.connect(f"file:{data_dir / 'archive.db'}?mode=ro", uri=True) as db:
        return int(db.execute("SELECT count(*) FROM processing_jobs WHERE status <> 'completed'").fetchone()[0])


def main() -> int:
    if not phase8.BINARY.exists():
        print("Missing binary: npm run tauri build -- --no-bundle", file=sys.stderr)
        return 2
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    workdir = pathlib.Path(tempfile.mkdtemp(prefix="archive-measure-"))
    data_dir = workdir / "data"
    documents = workdir / "Documents"
    documents.mkdir()
    rows: list[tuple[str, str, str]] = []
    xvfb = None
    process = None
    empty = "--empty" in sys.argv
    try:
        started = time.monotonic()
        if empty:
            data_dir.mkdir()
        else:
            subprocess.run(
                ["cargo", "test", "--release", "--lib", "perf::operations_of_phase_10", "--", "--ignored",
                 "--nocapture"],
                cwd=ROOT / "src-tauri",
                env={**os.environ, "ARCHIVE_PERF_KEEP": str(data_dir)},
                check=True,
                capture_output=True,
            )
            print(f"corpus written in {time.monotonic() - started:.0f} s", flush=True)
        xvfb = subprocess.Popen(["Xvfb", phase8.DISPLAY, "-screen", "0", "1440x900x24", "-nolisten", "tcp"])
        time.sleep(2)
        session = phase8.Session(data_dir, documents)
        launched = time.monotonic()
        process = subprocess.Popen([str(phase8.BINARY)], env=session.env, stdout=session.output, stderr=session.output)
        phase8.wait_for(lambda: bool(session.main_windows()), timeout=60)
        window = time.monotonic() - launched
        rows.append(("window shown", f"{window:.1f} s", ""))
        time.sleep(5)

        def sample(label: str) -> None:
            total, by_name = resident_megabytes(process.pid)
            detail = ", ".join(f"{name} {size:.0f}" for name, size in sorted(by_name.items(), key=lambda item: -item[1]))
            rows.append((label, f"{total:.0f} MB", detail))
            print(f"{label}: {total:.0f} MB ({detail})", flush=True)

        sample("overview")
        session.shot("1-overview")
        for label, position in (
            ("Library", SIDEBAR_LIBRARY),
            ("Notes", SIDEBAR_NOTES),
            ("graph", SIDEBAR_GRAPH),
        ):
            session.click(position, pause=4.0)
            sample(label)
        session.key("ctrl+k", pause=1.0)
        session.type("tension condensateur")
        time.sleep(3.0)
        sample("search (palette)")
        session.shot("2-search")
        session.key("Escape", pause=1.0)
        session.click(SIDEBAR_SETTINGS, pause=2.0)
        session.click(SETTINGS_STORAGE, pause=3.0)
        sample("Settings › Storage")
        if not empty:
            peak = 0.0
            deadline = time.monotonic() + 600
            while time.monotonic() < deadline:
                total, _ = resident_megabytes(process.pid)
                peak = max(peak, total)
                if pending_jobs(data_dir) == 0:
                    break
                time.sleep(5)
            engine = time.monotonic() - launched
            rows.append(("memory engine, peak while processing", f"{peak:.0f} MB",
                         f"done {engine:.0f} s after the launch"))
            time.sleep(10)
            sample("idle, engine done")
        session.shot("3-storage")
        # The same pages, five more times.
        for round_number in range(1, 6):
            for position in (SIDEBAR_LIBRARY, SIDEBAR_NOTES, SIDEBAR_GRAPH, SIDEBAR_SETTINGS):
                session.click(position, pause=2.5)
            sample(f"after round {round_number} of the pages")
    finally:
        if process is not None:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
        if xvfb is not None:
            xvfb.terminate()
        shutil.rmtree(workdir, ignore_errors=True)
    print("\n| Moment | Resident memory | Detail |\n|---|---|---|")
    for label, value, detail in rows:
        print(f"| {label} | {value} | {detail} |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
