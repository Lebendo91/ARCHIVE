#!/usr/bin/env bash
# Checks an ngspice executable built by build-ngspice.sh before it is shipped or used by the tests:
# - it is ngspice 47, without KLU;
# - it depends on no library outside the operating system (no readline, FFTW, OpenMP, GCC runtime DLL…);
# - it simulates a voltage divider in batch mode, init files ignored, and finds 2.5 V.
#
# Usage: scripts/ngspice/check-ngspice.sh <path to ngspice or ngspice.exe>
set -euo pipefail

engine=${1:?usage: check-ngspice.sh <path to ngspice executable>}
# An absolute path: the simulation below runs from its own folder.
engine="$(cd "$(dirname "$engine")" && pwd)/$(basename "$engine")"
fail() {
  echo "::error::ngspice check: $*" >&2
  exit 1
}

version=$("$engine" --version 2>&1 || true)
echo "$version"
grep -q "ngspice-47" <<<"$version" || fail "not ngspice 47"
if grep -qi "KLU" <<<"$version"; then fail "built with KLU (LGPL solver, excluded)"; fi

case "$(uname -s)" in
  MINGW* | MSYS*)
    dlls=$(objdump -p "$engine" | sed -n 's/^\s*DLL Name: //p' | tr 'A-Z' 'a-z' | sort -u)
    echo "Imported DLLs:"
    echo "$dlls"
    while read -r dll; do
      case "$dll" in
        kernel32.dll | user32.dll | advapi32.dll | shell32.dll | shlwapi.dll | msvcrt.dll | ucrtbase.dll | \
          ws2_32.dll | gdi32.dll | comdlg32.dll | psapi.dll | api-ms-win-*.dll) ;;
        *) fail "depends on $dll, which is not part of Windows" ;;
      esac
    done <<<"$dlls"
    ;;
  *)
    libraries=$(ldd "$engine")
    echo "$libraries"
    if grep -Eqi "readline|fftw|gomp|klu|edit" <<<"$libraries"; then
      fail "linked to an excluded library"
    fi
    ;;
esac

run=$(mktemp -d)
trap 'rm -rf "$run"' EXIT
cat >"$run/divider.cir" <<'EOF'
* ARCHIVE engine check
V1 in 0 5
R1 in out 1e3
R2 out 0 1e3
.op
.end
EOF
(cd "$run" && "$engine" -b -n "$run/divider.cir" >"$run/out.txt" 2>&1) || {
  cat "$run/out.txt"
  fail "the divider did not simulate"
}
grep -Eq "^\s*out\s+2\.500000e\+00" "$run/out.txt" || {
  cat "$run/out.txt"
  fail "the divider did not give 2.5 V"
}
echo "ngspice check passed: $engine"
