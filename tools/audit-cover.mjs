// Cover audit: does the layer order in data/muscles.json match what actually covers what
// in public/models/body.glb?
//
// Usage: node tools/audit-cover.mjs [--json out.json] [--entry <id>]   (npm run audit:cover)
//
// Method
// - Only the left side plus midline is measured (the model is mirrored, so the right side
//   gives the same answer). Each catalog entry's left (L) and midline (M) meshes are
//   rasterised orthographically onto a 3 mm grid from six outside directions
//   (anterior, posterior, lateral, medial, from below, from above). Each grid cell keeps the
//   nearest-to-viewer depth of that entry's surface.
// - Each area only uses the directions it is looked at from (AREA_DIRS), e.g. the sole
//   from below and the scalp from above. From those, B's "best" direction is the one where
//   B is most visible at the moment the slider makes B the outermost remaining layer: the
//   largest fraction of B's cells with nothing more than EPS in front of it, counting only
//   entries the slider has not already peeled (same area: lower layer; other area: lower
//   depthOf).
// - cover(A, B) = the fraction of B's cells, in B's best direction, where A's surface lies
//   more than EPS in front of B's surface.
// - Violations (exit 1):
//     same area:  cover >= 0.5 and layer(A) >= layer(B)
//     cross area: cover >= 0.5 and depthOf(A) > depthOf(B)  (one slider would peel B first)
//   Warnings (printed, no failure): the same tests with 0.25 <= cover < 0.5.
//   ALLOW lists pairs judged acceptable, each with a reason; they are printed, not failed.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const CELL = 0.003; // 3 mm grid
const EPS = 0.002; // 2 mm depth tolerance: touching surfaces do not count as cover
const FAIL_AT = 0.5;
const WARN_AT = 0.25;
const MIN_CELLS = 20; // a direction where B projects to fewer cells is not used as its best view

// [A covers B, why it is acceptable]
// The extraocular muscles project onto only 8-36 cells at 3 mm. They sit around the eyeball,
// which is not in the model, so a lateral or top view "through" the orbit sees one rectus
// behind another. No real outside view does that: from the front all of them appear together
// once the eyelid structures are removed.
const ALLOW = [
  ['lateral-rectus', 'medial-rectus', 'opposite walls of the orbit; the lateral view passes through the (unmodelled) eyeball'],
  ['superior-rectus', 'inferior-rectus', 'opposite walls of the orbit; the top view passes through the (unmodelled) eyeball'],
  ['levator-palpebrae-superioris', 'inferior-oblique', 'upper vs lower eyelid region; the top view passes through the (unmodelled) eyeball'],
];

const args = process.argv.slice(2);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const jsonOut = opt('--json');
const entryDebug = opt('--entry');

// u, v = grid axes; d = depth, smaller means nearer the viewer. glTF: +Y up, body faces +Z, left side at +X.
const DIRS = {
  ant: (p) => [p[0], p[1], -p[2]],
  post: (p) => [p[0], p[1], p[2]],
  lat: (p) => [p[2], p[1], -p[0]],
  med: (p) => [p[2], p[1], p[0]],
  below: (p) => [p[0], p[2], p[1]],
  above: (p) => [p[0], p[2], -p[1]],
};
const DIR_NAMES = Object.keys(DIRS);
const AREA_DIRS = {
  head: ['ant', 'post', 'lat', 'above'],
  neck: ['ant', 'post', 'lat'],
  'chest-abdomen': ['ant', 'post', 'lat', 'below'],
  back: ['post', 'lat'],
  shoulder: ['ant', 'post', 'lat', 'above'],
  'upper-arm': ['ant', 'post', 'lat', 'med'],
  forearm: ['ant', 'post', 'lat', 'med'],
  hand: ['ant', 'post', 'lat', 'med'],
  hip: ['ant', 'post', 'lat', 'below'],
  thigh: ['ant', 'post', 'lat', 'med'],
  leg: ['ant', 'post', 'lat', 'med'],
  foot: ['ant', 'lat', 'med', 'below'],
};

// ---- load ------------------------------------------------------------------
const t0 = Date.now();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('public/models/body.glb');
const muscles = JSON.parse(fs.readFileSync('data/muscles.json', 'utf8'));
const nodeBySrc = new Map(doc.getRoot().listNodes().map((n) => [n.getExtras().src, n]));

for (const m of muscles) if (!AREA_DIRS[m.region]) throw new Error(`${m.id}: unknown area ${m.region}`);
const maxLayer = {};
for (const m of muscles) maxLayer[m.region] = Math.max(maxLayer[m.region] ?? 1, m.layer);
const depthOf = (m) => (maxLayer[m.region] <= 1 ? 1 : (m.layer - 1) / (maxLayer[m.region] - 1));

// ---- rasterise ---------------------------------------------------------------
// Grid: u, v in [-1, 2] m at 3 mm -> 1000 x 1000 cells; key = iu * 1000 + iv.
const N = 1000;
const OFF = 1.0;
const scratch = new Float32Array(N * N).fill(Infinity);

/** Returns { keys: Int32Array (sorted), depth: Float32Array } for one entry in one direction. */
function rasterise(tris, dir) {
  const f = DIRS[dir];
  const touched = [];
  const q = new Array(3);
  for (let t = 0; t < tris.length; t += 9) {
    for (let k = 0; k < 3; k++) q[k] = f([tris[t + 3 * k], tris[t + 3 * k + 1], tris[t + 3 * k + 2]]);
    const ax = (q[0][0] + OFF) / CELL, ay = (q[0][1] + OFF) / CELL;
    const bx = (q[1][0] + OFF) / CELL, by = (q[1][1] + OFF) / CELL;
    const cx = (q[2][0] + OFF) / CELL, cy = (q[2][1] + OFF) / CELL;
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const px = x + 0.5, py = y + 0.5;
        const w1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den;
        const w2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den;
        const w3 = 1 - w1 - w2;
        if (w1 < -1e-6 || w2 < -1e-6 || w3 < -1e-6) continue;
        const d = w1 * q[0][2] + w2 * q[1][2] + w3 * q[2][2];
        const key = x * N + y;
        if (scratch[key] === Infinity) touched.push(key);
        if (d < scratch[key]) scratch[key] = d;
      }
    }
  }
  touched.sort((a, b) => a - b);
  const keys = Int32Array.from(touched);
  const depth = new Float32Array(keys.length);
  for (let i = 0; i < keys.length; i++) { depth[i] = scratch[keys[i]]; scratch[keys[i]] = Infinity; }
  return { keys, depth };
}

function worldTriangles(nodeNames) {
  const out = [];
  const e = [0, 0, 0];
  for (const name of nodeNames) {
    const node = nodeBySrc.get(name);
    if (!node?.getMesh()) throw new Error(`no mesh node ${name}`);
    const m = node.getWorldMatrix();
    for (const prim of node.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const P = new Float64Array(pos.getCount() * 3);
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, e);
        P[3 * i] = m[0] * e[0] + m[4] * e[1] + m[8] * e[2] + m[12];
        P[3 * i + 1] = m[1] * e[0] + m[5] * e[1] + m[9] * e[2] + m[13];
        P[3 * i + 2] = m[2] * e[0] + m[6] * e[1] + m[10] * e[2] + m[14];
      }
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      for (let j = 0; j < count; j++) {
        const v = idx ? idx.getScalar(j) : j;
        out.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]);
      }
    }
  }
  return out;
}

const entries = muscles.map((m) => {
  const tris = worldTriangles([...(m.meshes.L ?? []), ...(m.meshes.M ?? [])]);
  const r = {};
  for (const dir of DIR_NAMES) r[dir] = rasterise(tris, dir);
  return { m, r };
});
const tRaster = Date.now();

// all entries per cell per direction, as compressed rows (cell -> [entry, depth]...)
const cells = {};
for (const dir of DIR_NAMES) {
  const start = new Int32Array(N * N + 1);
  for (const en of entries) for (const k of en.r[dir].keys) start[k + 1]++;
  for (let k = 0; k < N * N; k++) start[k + 1] += start[k];
  const fill = start.slice(0, N * N);
  const who = new Int32Array(start[N * N]), dep = new Float32Array(start[N * N]);
  entries.forEach((en, ei) => {
    const { keys, depth } = en.r[dir];
    for (let i = 0; i < keys.length; i++) { const at = fill[keys[i]]++; who[at] = ei; dep[at] = depth[i]; }
  });
  cells[dir] = { start, who, dep };
}

const peeledBefore = (x, b) => (x.region === b.region ? x.layer < b.layer : depthOf(x) < depthOf(b));

function exposure(ei, dir) {
  const { keys, depth } = entries[ei].r[dir];
  if (!keys.length) return 0;
  const { start, who, dep } = cells[dir];
  const b = entries[ei].m;
  let free = 0;
  for (let i = 0; i < keys.length; i++) {
    let blocked = false;
    for (let at = start[keys[i]]; at < start[keys[i] + 1] && !blocked; at++) {
      const x = who[at];
      if (x !== ei && dep[at] < depth[i] - EPS && !peeledBefore(entries[x].m, b)) blocked = true;
    }
    if (!blocked) free++;
  }
  return free / keys.length;
}

/** Fraction of B's cells where A lies more than EPS in front (merge join over sorted keys). */
function cover(a, b) {
  const A = a.keys, Ad = a.depth, B = b.keys, Bd = b.depth;
  if (!A.length || !B.length || A[A.length - 1] < B[0] || B[B.length - 1] < A[0]) return 0;
  let i = 0, j = 0, n = 0;
  while (i < A.length && j < B.length) {
    if (A[i] < B[j]) i++;
    else if (A[i] > B[j]) j++;
    else { if (Ad[i] < Bd[j] - EPS) n++; i++; j++; }
  }
  return n / B.length;
}

// best direction per entry
for (const [ei, en] of entries.entries()) {
  const dirs = AREA_DIRS[en.m.region];
  let usable = dirs.filter((d) => en.r[d].keys.length >= MIN_CELLS);
  if (!usable.length) usable = dirs;
  let best = usable[0], bestExp = -1;
  for (const d of usable) {
    const x = exposure(ei, d);
    if (x > bestExp + 1e-9 || (Math.abs(x - bestExp) < 1e-9 && en.r[d].keys.length > en.r[best].keys.length)) { best = d; bestExp = x; }
  }
  en.best = best;
  en.exposure = bestExp;
}

// ---- pairs -----------------------------------------------------------------
const allow = new Map(ALLOW.map(([a, b, why]) => [`${a}>${b}`, why]));
const usedAllow = new Set();
const violations = [], warnings = [], allowed = [], pairs = [];
for (const B of entries) {
  for (const A of entries) {
    if (A === B) continue;
    const c = cover(A.r[B.best], B.r[B.best]);
    if (c < WARN_AT) continue;
    const same = A.m.region === B.m.region;
    const bad = same ? A.m.layer >= B.m.layer : depthOf(A.m) > depthOf(B.m);
    const row = {
      a: A.m.id, b: B.m.id, cover: +c.toFixed(2), dir: B.best, same,
      la: `${A.m.region}:${A.m.layer}`, lb: `${B.m.region}:${B.m.layer}`,
      da: +depthOf(A.m).toFixed(2), db: +depthOf(B.m).toFixed(2),
    };
    pairs.push(row);
    if (!bad) continue;
    const key = `${row.a}>${row.b}`;
    if (allow.has(key)) { usedAllow.add(key); allowed.push({ ...row, why: allow.get(key) }); }
    else if (c >= FAIL_AT) violations.push(row);
    else warnings.push(row);
  }
}
const bySeverity = (p, q) => q.cover - p.cover;
violations.sort(bySeverity); warnings.sort(bySeverity); allowed.sort(bySeverity);

const fmt = (r) => `${r.cover.toFixed(2)} ${r.dir.padEnd(5)} ${r.a} (${r.la}${r.same ? '' : ` d${r.da}`}) covers ${r.b} (${r.lb}${r.same ? '' : ` d${r.db}`})`;
if (entryDebug) {
  const en = entries.find((e) => e.m.id === entryDebug);
  if (!en) throw new Error(`no entry ${entryDebug}`);
  console.log(`${entryDebug}: best ${en.best}, exposure ${en.exposure.toFixed(2)}, cells ${DIR_NAMES.map((d) => `${d}:${en.r[d].keys.length}`).join(' ')}`);
  for (const p of pairs.filter((p) => p.b === entryDebug || p.a === entryDebug).sort(bySeverity)) console.log('  ' + fmt(p));
}
for (const r of violations) console.log(`FAIL  ${fmt(r)}`);
for (const r of warnings) console.log(`WARN  ${fmt(r)}`);
for (const r of allowed) console.log(`ALLOW ${fmt(r)} -- ${r.why}`);
for (const key of allow.keys()) if (!usedAllow.has(key)) console.log(`NOTE  allow-list entry ${key} is not needed any more`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ pairs, entries: entries.map((e) => ({ id: e.m.id, best: e.best, exposure: e.exposure })) }));
const mem = process.memoryUsage();
console.log(`entries ${entries.length}, pairs with cover >= ${WARN_AT}: ${pairs.length}; violations ${violations.length}, warnings ${warnings.length}, allowed ${allowed.length}`);
console.log(`time: raster ${((tRaster - t0) / 1000).toFixed(1)} s, total ${((Date.now() - t0) / 1000).toFixed(1)} s; rss ${(mem.rss / 2 ** 20).toFixed(0)} MiB`);
process.exit(violations.length ? 1 : 0);
