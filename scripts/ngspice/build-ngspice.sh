#!/usr/bin/env bash
# Builds the ngspice simulator shipped with ARCHIVE (ARCHITECTURE §17.1), from its source archive checked against
# a pinned SHA-256, without any GPL component nor external library: no OSDI (MPL), no KLU (LGPL), no readline or
# FFTW (GPL), no OpenMP. The executable keeps the XSPICE framework (public domain; ngspice 47 does not compile
# without it), but XSPICE's code models, built as separate .cm libraries and among which `table` is GPL, are never
# shipped nor loaded. What remains is BSD and public-domain code, plus numparam (LGPL), part of ngspice's core,
# and cppduals (MPL 2.0, a header library of the HICUM L2 transistor model, which ngspice's COPYING does not list).
#
# Runs on Linux and in an MSYS2 MINGW64 shell on Windows, on a throwaway CI machine: the archive's `configure`
# script is downloaded code, never run on a development machine.
#
# Usage: scripts/ngspice/build-ngspice.sh <output directory>
# Writes the executable (ngspice or ngspice.exe), its licences (ngspice's COPYING, then the components compiled
# into it) and the source archive itself, which the LGPL and the MPL ask to make available with the binary.
set -euo pipefail

VERSION=47
SHA256=894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f
URL="https://downloads.sourceforge.net/project/ngspice/ng-spice-rework/${VERSION}/ngspice-${VERSION}.tar.gz"

out=${1:?usage: build-ngspice.sh <output directory>}
mkdir -p "$out"
out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

archive="$work/ngspice-${VERSION}.tar.gz"
curl --fail --silent --show-error --location --retry 4 --retry-delay 5 --output "$archive" "$URL"
echo "${SHA256}  ${archive}" | sha256sum --check --strict -
tar -xzf "$archive" -C "$work"
cd "$work/ngspice-${VERSION}"

# The optimisation ngspice uses by default (an explicit CFLAGS replaces its defaults). Recent GCC versions (14 and
# later, MSYS2's) turn implicit declarations into errors, and XSPICE's code models have some
# (xspice/icm/xtradev/seegenerator): back to warnings, for those models that are compiled but never shipped.
cflags="-O2 -Wno-error=implicit-function-declaration -Wno-error=incompatible-pointer-types -Wno-error=int-conversion"

options=(
  --disable-debug
  --without-x
  --disable-osdi
  --disable-cider
  --disable-klu
  --with-readline=no
  --with-editline=no
  --with-fftw3=no
  --disable-openmp
)

windows=false
case "$(uname -s)" in
  MINGW* | MSYS*) windows=true ;;
esac

./configure "${options[@]}" CFLAGS="$cflags" LDFLAGS="-s"
if $windows; then
  # One self-contained console executable: the GCC runtime, libstdc++ (HICUM is C++) and winpthreads (which also
  # provides clock_gettime) are linked in, so nothing but Windows' own DLLs is needed next to it. In LDFLAGS,
  # libtool keeps -static for itself (static libtool libraries), and the executable is linked by the C driver,
  # for which -static-libstdc++ does nothing (libstdc++ comes as -lstdc++ in LIBS): -all-static, for this one
  # link, makes libtool pass -static to GCC.
  make -j"$(nproc)" ngspice_LDFLAGS=-all-static
  executable=ngspice.exe
else
  make -j"$(nproc)"
  executable=ngspice
fi

# The executable only: never the code models (src/xspice/icm/*/*.cm).
cp "src/${executable}" "$out/${executable}"
cp "$archive" "$out/"

notices="$out/ngspice-COPYING.txt"
cp COPYING "$notices"
{
  printf '\n%s\n' "================================================================================"
  printf '%s\n' "Components compiled into this ngspice executable (ARCHIVE's build of ngspice ${VERSION})"
  printf '%s\n\n' "================================================================================"
  printf '%s\n' "* cppduals (src/include/cppduals), used by the HICUM L2 model: Mozilla Public License 2.0"
  printf '%s\n' "  (https://mozilla.org/MPL/2.0/). The complete source code of this build is the archive"
  printf '%s\n' "  ngspice-${VERSION}.tar.gz (SHA-256 ${SHA256}),"
  printf '%s\n' "  published with ARCHIVE's installers and at"
  printf '%s\n' "  https://sourceforge.net/projects/ngspice/files/ng-spice-rework/${VERSION}/"
} >>"$notices"
if $windows; then
  {
    printf '\n%s\n' "* The GCC runtime and libstdc++: GNU GPL version 3 with the GCC Runtime Library Exception,"
    printf '%s\n' "  which allows them in a program compiled by GCC under any licence."
    printf '%s\n\n' "* mingw-w64 winpthreads: MIT and BSD licences, reproduced below."
  } >>"$notices"
  # The notice the MIT and BSD licences ask to reproduce, as MSYS2 installs it.
  winpthreads=$(find /mingw64/share/licenses -ipath '*winpthreads*' -type f 2>/dev/null | sort | head -n 1 || true)
  [ -n "$winpthreads" ] || {
    echo "::error::the licence of winpthreads was not found under /mingw64/share/licenses" >&2
    exit 1
  }
  cat "$winpthreads" >>"$notices"
fi
echo "ngspice ${VERSION} built: $out/${executable}"
