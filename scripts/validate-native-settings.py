#!/usr/bin/env python3
"""Native validation of the settings of Phase 10 (specification §15.1 and §15.2) on the production binary.

Three launches under Xvfb, in a temporary data folder (`ARCHIVE_DATA_DIR`), never the user's data:
1. A workspace is created (Ctrl+Shift+N). In Settings › General, the startup page « Bibliothèque » and that
   workspace as the default one are chosen: the database holds both. The Library is shown, for reference.
2. After a real restart, ARCHIVE opens on the Library, exactly as shown before. A note created with Ctrl+N goes to
   the default workspace. The startup page « Dernière page consultée » and the largest text size are chosen; the
   Notes page is shown, for reference.
3. After a real restart, ARCHIVE opens on the Notes page (remembered by the web view), in the largest text size.

The pages are compared pixel by pixel with ImageMagick: a page shown at startup must match the page shown before
the restart, and differ from the others. The log holds no error and no Content Security Policy violation.

Screenshots go to visual-audit/native-settings/. Prerequisites: `npm run tauri build -- --no-bundle`, then Xvfb,
xdotool and ImageMagick. Exit code 0 only if every check passes.
"""

from __future__ import annotations

import importlib.util
import json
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

OUT = ROOT / "visual-audit" / "native-settings"
phase8.OUT = OUT
phase8.DISPLAY = ":95"
check = phase8.check
wait_for = phase8.wait_for

WORKSPACE = "Recherche"
NOTE = "Note du jour"
# Places in the 1440×900 window (the layout of the visual audit at that size).
SIDEBAR_LIBRARY = (92, 132)
SIDEBAR_SETTINGS = (89, 780)
SETTINGS_APPEARANCE = (354, 144)
STARTUP_LIBRARY = (922, 457)
STARTUP_LAST_PAGE = (922, 529)
DEFAULT_WORKSPACE = (780, 727)
TEXT_LARGER = (1036, 403)
# The sidebar link to the notes once the text is 25 % larger.
SIDEBAR_NOTES_LARGER = (86, 210)
# Notifications of the settings saved last five seconds: shots wait for them to go.
TOASTS_GONE = 6.5
# Pixels that may differ between two shots of the same page (the storage used, shown in the sidebar, changes as
# the database is written), out of 1440 × 900.
SAME_PAGE = 6_000


def setting(session: phase8.Session, key: str) -> object:
    with session.database() as db:
        row = db.execute("SELECT setting_value FROM app_settings WHERE setting_key = ?", (key,)).fetchone()
    return None if row is None else json.loads(row[0])


def difference(first: pathlib.Path, second: pathlib.Path) -> int:
    """Pixels that differ between two screenshots (ImageMagick prints the count on stderr)."""
    result = subprocess.run(
        ["compare", "-metric", "AE", "-fuzz", "3%", str(first), str(second), "null:"],
        capture_output=True,
        text=True,
        check=False,
    )
    try:
        return int(float(result.stderr.split()[0]))
    except (IndexError, ValueError):
        return 1_440 * 900


def settled_shot(session: phase8.Session, name: str) -> pathlib.Path:
    """A shot once the notifications are gone, the pointer where `launch` leaves it."""
    session.click(phase8.EMPTY_AREA, pause=TOASTS_GONE)
    return session.shot(name)


def first_launch(session: phase8.Session) -> tuple[str, pathlib.Path, pathlib.Path]:
    process = session.launch()
    overview = settled_shot(session, "01-overview-by-default")
    session.key("ctrl+shift+n")
    session.type(WORKSPACE)
    session.key("Return", pause=2.0)
    with session.database() as db:
        row = db.execute("SELECT id FROM workspaces WHERE name = ?", (WORKSPACE,)).fetchone()
    check("the workspace is created", row is not None)
    workspace = str(row[0]) if row else ""

    session.click(SIDEBAR_SETTINGS, pause=2.0)
    session.click(STARTUP_LIBRARY, pause=1.5)
    check("the startup page is saved by the core", setting(session, "general.startup_page") == "library",
          setting(session, "general.startup_page"))
    # The native list of the select: the first workspace comes right after « Aucun ».
    session.click(DEFAULT_WORKSPACE, pause=1.5)
    session.key("Down", pause=0.4)
    session.key("Return", pause=1.5)
    session.shot("02-general-settings")
    check("the default workspace is saved by the core", setting(session, "general.default_workspace") == workspace,
          setting(session, "general.default_workspace"))

    session.click(SIDEBAR_LIBRARY, pause=2.0)
    library = settled_shot(session, "03-library-before-the-restart")
    session.stop(process)
    return workspace, overview, library


def second_launch(session: phase8.Session, workspace: str, overview: pathlib.Path,
                  library: pathlib.Path) -> pathlib.Path:
    process = session.launch()
    opened = settled_shot(session, "04-opened-after-the-restart")
    same = difference(opened, library)
    check("after a restart, ARCHIVE opens on the Library chosen", same <= SAME_PAGE, same)
    other = difference(opened, overview)
    check("and not on the Overview", other > 10 * SAME_PAGE, other)

    session.key("ctrl+n", pause=2.0)
    session.type(NOTE)
    session.key("Return")
    session.type("Une note creee hors de tout espace.")
    time.sleep(3)  # autosave
    session.click(SIDEBAR_SETTINGS, pause=2.0)
    with session.database() as db:
        row = db.execute("SELECT workspace_id FROM notes WHERE title = ?", (NOTE,)).fetchone()
    check("a note created outside any workspace goes to the default workspace",
          row is not None and row[0] == workspace, None if row is None else row[0])

    session.click(STARTUP_LAST_PAGE, pause=1.5)
    check("« Dernière page consultée » is saved", setting(session, "general.startup_page") == "last_page",
          setting(session, "general.startup_page"))
    session.click(SETTINGS_APPEARANCE, pause=1.5)
    session.click(TEXT_LARGER, pause=1.5)
    session.shot("05-larger-text")
    check("the text size is saved", setting(session, "appearance.text_size") == "larger",
          setting(session, "appearance.text_size"))
    session.click(SIDEBAR_NOTES_LARGER, pause=2.0)
    notes = settled_shot(session, "06-notes-before-the-restart")
    session.stop(process)
    return notes


def third_launch(session: phase8.Session, notes: pathlib.Path, library: pathlib.Path) -> None:
    process = session.launch()
    opened = settled_shot(session, "07-opened-on-the-last-page")
    same = difference(opened, notes)
    check("after a restart, ARCHIVE opens on the last page shown, with the larger text", same <= SAME_PAGE, same)
    other = difference(opened, library)
    check("and not on the Library", other > 10 * SAME_PAGE, other)
    session.stop(process)


def main() -> int:
    if not phase8.BINARY.exists():
        print("Missing binary: npm run tauri build -- --no-bundle", file=sys.stderr)
        return 2
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    xvfb = subprocess.Popen(["Xvfb", phase8.DISPLAY, "-screen", "0", "1440x900x24", "-nolisten", "tcp"])
    time.sleep(2)
    workdir = pathlib.Path(tempfile.mkdtemp(prefix="archive-settings-"))
    data_dir = workdir / "data"
    documents = workdir / "Documents"
    documents.mkdir()
    try:
        session = phase8.Session(data_dir, documents)
        workspace, overview, library = first_launch(session)
        notes = second_launch(session, workspace, overview, library)
        third_launch(session, notes, library)
    finally:
        xvfb.terminate()
        log_file = data_dir / "logs" / "archive.log"
        log = log_file.read_text(encoding="utf-8") if log_file.exists() else ""
        if (data_dir / "logs").exists():
            shutil.copytree(data_dir / "logs", OUT / "logs", dirs_exist_ok=True)
        shutil.rmtree(workdir, ignore_errors=True)
    errors = [line for line in log.splitlines() if "[ERROR]" in line]
    check("no error in the log", not errors, errors[:3])
    check("no Content Security Policy violation reported", "CSP violation" not in log)
    failed = [name for name, ok in phase8.checks if not ok]
    print(f"\n{len(phase8.checks) - len(failed)}/{len(phase8.checks)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
