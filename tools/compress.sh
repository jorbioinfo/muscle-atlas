#!/usr/bin/env bash
# Task 2, Step 2: assets-src/raw.glb -> public/models/body.glb
#   dedup -> weld -> (simplify: not needed, see below) -> meshopt
#
# Usage: tools/compress.sh [in.glb] [out.glb]   (or: npm run compress)
# Intermediates in assets-src/compress-tmp/ are removed on exit.
# Run from the repo root, after tools/export_muscles.py, with no Blender
# process running (one heavy process at a time).
#
# simplify is deliberately skipped: the raw export is ~2.70 M triangles, under
# the 3 M budget, and muscle shape accuracy is a project goal. If a future
# export goes over budget, simplify bones first (not muscles) and record it.
#
# meshopt quantises POSITION to 14 bits per mesh bounding box (positive node
# scale/translation restore it). The largest mesh is ~0.6 m across, so the
# step is <= 0.6 / 16383 m ~= 0.04 mm. Normals 10 bits.
set -euo pipefail
cd "$(dirname "$0")/.."

IN="${1:-assets-src/raw.glb}"
OUT="${2:-public/models/body.glb}"
TMP="assets-src/compress-tmp"
GT="node_modules/.bin/gltf-transform"

mkdir -p "$TMP" "$(dirname "$OUT")"
trap 'rm -rf "$TMP"' EXIT
"$GT" dedup "$IN" "$TMP/1-dedup.glb"
"$GT" weld "$TMP/1-dedup.glb" "$TMP/2-weld.glb"
"$GT" meshopt "$TMP/2-weld.glb" "$OUT" \
  --level high --quantization-volume mesh \
  --quantize-position 14 --quantize-normal 10
ls -l "$IN" "$OUT"
