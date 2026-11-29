#!/usr/bin/env bash
# Builds the ngspice simulator shipped with ARCHIVE (ARCHITECTURE §17.1), from its source archive checked against
# a pinned SHA-256, without any GPL component nor external library: no OSDI (MPL), no KLU (LGPL), no readline or
# FFTW (GPL), no OpenMP. The executable keeps the XSPICE framework (public domain; ngspice 47 does not compile
# without it), but XSPICE's code models, built as separate .cm libraries and among which `table` is GPL, are never
# shipped nor loaded. What remains is BSD and public-domain code, plus numparam (LGPL), part of ngspice's core.
#
# Runs on Linux and in an MSYS2 MINGW64 shell on Windows, on a throwaway CI machine: the archive's `configure`
# script is downloaded code, never run on a development machine.
#
# Usage: scripts/ngspice/build-ngspice.sh <output directory>
# Writes the executable (ngspice or ngspice.exe), ngspice's licence (COPYING) and the source archive itself, which
# the LGPL asks to make available with the binary.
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

case "$(uname -s)" in
  MINGW* | MSYS*)
    # One self-contained console executable: the GCC runtime and winpthreads are linked in (GCC Runtime Library
    # Exception, MIT/ZPL licences), so nothing but Windows' own DLLs is needed next to it.
    ./configure "${options[@]}" CFLAGS="$cflags" LDFLAGS="-s -static -static-libgcc -static-libstdc++"
    executable=ngspice.exe
    ;;
  *)
    ./configure "${options[@]}" CFLAGS="$cflags" LDFLAGS="-s"
    executable=ngspice
    ;;
esac

make -j"$(nproc)"
# The executable only: never the code models (src/xspice/icm/*/*.cm).
cp "src/${executable}" "$out/${executable}"
cp COPYING "$out/ngspice-COPYING.txt"
cp "$archive" "$out/"
echo "ngspice ${VERSION} built: $out/${executable}"
