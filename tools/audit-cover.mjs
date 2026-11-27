// Cover audit: does the layer order in data/muscles.json match what actually covers what
// in public/models/body.glb?
//
// Usage: node tools/audit-cover.mjs [--json out.json] [--entry <id>] [--self-test]
//        (npm run audit:cover)
//
// Method
// - Only the left side plus midline is measured; the model is mirrored. Each catalog entry's
//   L + M meshes and every left/midline bone are rasterised orthographically onto a 3 mm
//   grid. Each cell keeps the nearest-to-viewer depth.
// - Views: anterior, posterior, lateral, medial, below, above. Each area uses only the views
//   it can be looked at from (AREA_VIEWS). Some views are clipped to the area's own volume,
//   which discards fragments nearer the viewer than a clip plane:
//     - medial views of limb segments, so the trunk and other segments do not count
//     - the neck from below (submental), so the trunk does not count
//     - the foot from above (dorsum), so the leg does not count
// - Bones are occluders: cells of B with bone more than EPS in front are dropped. The app
//   always draws bones, so those cells can never be seen and cover through bone means nothing.
// - The view never depends on the layer table. For a pair (A, B):
//     - B's candidate views are those where its bone-free projected area is at least 0.6 of
//       its largest bone-free area (and at least MIN_CELLS cells).
//     - Among those, take the view where B would be most exposed if A were removed (fraction of
//       bone-free cells with no other entry in front). Ties go to the larger area.
//     - cover(A, B) = the fraction of B's bone-free cells, in that view, with A more than EPS
//       in front.
// - Violations (exit 1):
//     same area:  cover >= 0.5 and layer(A) >= layer(B)
//     cross area: cover >= 0.5 and depthOf(A) >= depthOf(B)  (A must be strictly shallower)
//   Warnings (printed, no failure): the same tests with 0.25 <= cover < 0.5.
//   ALLOW lists pairs judged acceptable, each with a reason; they are printed, not failed.
// - --self-test applies known-wrong layer edits (INJECTIONS) and checks that each one fails on
//   the expected pair, and that the real table passes.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const CELL = 0.003; // 3 mm grid
const EPS = 0.002; // 2 mm depth tolerance: touching surfaces do not count as cover
const FAIL_AT = 0.5;
const WARN_AT = 0.25;
const MIN_CELLS = 8; // ~0.7 cm^2; below this a view is too coarse to judge at 3 mm
const VIEW_AREA_FRACTION = 0.6;
const CLIP_MARGIN = 0.01;

// [A covers B, why it is acceptable]. Empty: with bones as occluders and clipped views,
// the round-2 extraocular entries are no longer needed (the orbit's bone hides those views).
const ALLOW = [];

// Known-wrong layer edits for --self-test: [description, {id: layer}, [expected failing A, B]]
const INJECTIONS = [
  ['biceps under brachialis', { 'biceps-brachii': 3 }, ['biceps-brachii', 'brachialis']],
  ['triceps under brachialis', { 'triceps-brachii': 3 }, ['triceps-brachii', 'coracobrachialis']],
  ['FDS under FDP', { 'flexor-digitorum-superficialis': 4 }, ['flexor-digitorum-superficialis', 'flexor-digitorum-profundus']],
  ['supinator = ECRB', { supinator: 2 }, ['extensor-carpi-radialis-brevis', 'supinator']],
  ['vastus intermedius = vastus lateralis', { 'vastus-intermedius': 2 }, ['vastus-lateralis', 'vastus-intermedius']],
  ['rectus abdominis = external oblique', { 'rectus-abdominis': 1 }, ['external-abdominal-oblique', 'rectus-abdominis']],
  ['ECRB = ECRL', { 'extensor-carpi-radialis-brevis': 1 }, ['extensor-carpi-radialis-longus', 'extensor-carpi-radialis-brevis']],
  ['soleus = gastrocnemius', { soleus: 1 }, ['gastrocnemius', 'soleus']],
  ['pectoralis minor = major', { 'pectoralis-minor': 1 }, ['pectoralis-major', 'pectoralis-minor']],
  ['gluteus medius = maximus', { 'gluteus-medius': 1 }, ['gluteus-maximus', 'gluteus-medius']],
  ['rhomboid major = trapezius', { 'rhomboid-major': 1 }, ['trapezius', 'rhomboid-major']],
  ['teres minor = deltoid', { 'teres-minor': 1 }, ['deltoid', 'teres-minor']],
];

const args = process.argv.slice(2);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const jsonOut = opt('--json');
const entryDebug = opt('--entry');
const selfTest = args.includes('--self-test');

// u, v = grid axes; d = depth, smaller means nearer the viewer. glTF: +Y up, body faces +Z, left side at +X.
const DIRS = {
  ant: (x, y, z) => [x, y, -z],
  post: (x, y, z) => [x, y, z],
  lat: (x, y, z) => [z, y, -x],
  med: (x, y, z) => [z, y, x],
  below: (x, y, z) => [x, z, y],
  above: (x, y, z) => [x, z, -y],
};
// A view is a direction plus an optional clip. The clip is the set of entry ids whose extent
// along the view axis sets the near plane: fragments nearer the viewer than
// (nearest extent of those entries - CLIP_MARGIN) are discarded.
const LIMB = ['ant', 'post', 'lat', 'med*'];
const AREA_VIEWS = {
  // no posterior view: the back of the head carries only the occipital scalp (seen from the
  // side and above too); a posterior view of the deep face passes through the neck.
  head: ['ant', 'lat', 'above'],
  neck: ['ant', 'post', 'lat', 'below*'],
  'chest-abdomen': ['ant', 'post', 'lat', 'below'],
  back: ['post', 'lat'],
  shoulder: ['ant', 'post', 'lat', 'above'],
  'upper-arm': LIMB,
  forearm: LIMB,
  hand: LIMB,
  hip: ['ant', 'post', 'lat', 'below'],
  thigh: LIMB,
  leg: LIMB,
  foot: ['ant', 'lat', 'med*', 'below', 'above*'],
};
// clip reference entries: the area itself, except the submental view, whose plane is set by the
// suprahyoid muscles (the neck area's platysma reaches down onto the chest).
const CLIP_REF = { 'neck:below*': ['digastric', 'mylohyoid', 'geniohyoid', 'stylohyoid'] };

// ---- load ------------------------------------------------------------------
const t0 = Date.now();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('public/models/body.glb');
const muscles = JSON.parse(fs.readFileSync('data/muscles.json', 'utf8'));
const allNodes = doc.getRoot().listNodes().filter((n) => n.getMesh());
const nodeBySrc = new Map(allNodes.map((n) => [n.getExtras().src, n]));
const boneNodes = allNodes.filter((n) => n.getExtras().src.startsWith('b:') && !n.getExtras().src.endsWith('.r'));
for (const m of muscles) if (!AREA_VIEWS[m.region]) throw new Error(`${m.id}: unknown area ${m.region}`);

/** World-space triangle soup (Float32Array, 9 numbers per triangle) for a list of nodes. */
function worldTriangles(nodes) {
  let total = 0;
  for (const node of nodes) {
    for (const prim of node.getMesh().listPrimitives()) total += prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount();
  }
  const out = new Float32Array(total * 3);
  let o = 0;
  const e = [0, 0, 0];
  for (const node of nodes) {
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
        out[o++] = P[3 * v]; out[o++] = P[3 * v + 1]; out[o++] = P[3 * v + 2];
      }
    }
  }
  return out;
}

const entryTris = muscles.map((m) => worldTriangles([...(m.meshes.L ?? []), ...(m.meshes.M ?? [])].map((s) => {
  const n = nodeBySrc.get(s);
  if (!n) throw new Error(`no glb node ${s}`);
  return n;
})));
const boneTris = worldTriangles(boneNodes);

// ---- rasterise ---------------------------------------------------------------
const N = 1000; // grid: u, v in [-1, 2] m at 3 mm
const OFF = 1.0;
const scratch = new Float32Array(N * N).fill(Infinity);

/** Rasterise into the scratch grid; fragments with depth < near are clipped. Returns touched cells. */
function rasterInto(tris, dir, near, grid, touched) {
  const f = DIRS[dir];
  for (let t = 0; t < tris.length; t += 9) {
    const a = f(tris[t], tris[t + 1], tris[t + 2]);
    const b = f(tris[t + 3], tris[t + 4], tris[t + 5]);
    const c = f(tris[t + 6], tris[t + 7], tris[t + 8]);
    if (a[2] < near && b[2] < near && c[2] < near) continue;
    const ax = (a[0] + OFF) / CELL, ay = (a[1] + OFF) / CELL;
    const bx = (b[0] + OFF) / CELL, by = (b[1] + OFF) / CELL;
    const cx = (c[0] + OFF) / CELL, cy = (c[1] + OFF) / CELL;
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
        const d = w1 * a[2] + w2 * b[2] + w3 * c[2];
        if (d < near) continue;
        const key = x * N + y;
        if (touched && grid[key] === Infinity) touched.push(key);
        if (d < grid[key]) grid[key] = d;
      }
    }
  }
}

function sparse(tris, dir, near) {
  const touched = [];
  rasterInto(tris, dir, near, scratch, touched);
  touched.sort((a, b) => a - b);
  const keys = Int32Array.from(touched);
  const depth = new Float32Array(keys.length);
  for (let i = 0; i < keys.length; i++) { depth[i] = scratch[keys[i]]; scratch[keys[i]] = Infinity; }
  return { keys, depth };
}

function nearPlane(area, view) {
  if (!view.endsWith('*')) return -Infinity;
  const dir = view.slice(0, -1);
  const ids = CLIP_REF[`${area}:${view}`] ?? muscles.filter((m) => m.region === area).map((m) => m.id);
  let near = Infinity;
  for (const id of ids) {
    const tris = entryTris[muscles.findIndex((m) => m.id === id)];
    for (let t = 0; t < tris.length; t += 3) near = Math.min(near, DIRS[dir](tris[t], tris[t + 1], tris[t + 2])[2]);
  }
  return near - CLIP_MARGIN;
}

// distinct views: plain directions are shared; clipped views are per area
const views = new Map(); // name -> { dir, near, r: [sparse per entry], bone: Float32Array, csr }
function viewFor(area, v) {
  const name = v.endsWith('*') ? `${area}:${v}` : v;
  if (!views.has(name)) views.set(name, { name, dir: v.replace('*', ''), near: nearPlane(area, v) });
  return name;
}
const areaViews = {};
for (const area of Object.keys(AREA_VIEWS)) areaViews[area] = AREA_VIEWS[area].map((v) => viewFor(area, v));

for (const view of views.values()) {
  view.r = entryTris.map((tris) => sparse(tris, view.dir, view.near));
  view.bone = new Float32Array(N * N).fill(Infinity);
  rasterInto(boneTris, view.dir, view.near, view.bone, null);
  // all entries per cell (compressed rows)
  const start = new Int32Array(N * N + 1);
  for (const r of view.r) for (const k of r.keys) start[k + 1]++;
  for (let k = 0; k < N * N; k++) start[k + 1] += start[k];
  const fill = start.slice(0, N * N);
  const who = new Int32Array(start[N * N]), dep = new Float32Array(start[N * N]);
  view.r.forEach((r, ei) => {
    for (let i = 0; i < r.keys.length; i++) { const at = fill[r.keys[i]]++; who[at] = ei; dep[at] = r.depth[i]; }
  });
  view.csr = { start, who, dep };
}
const tRaster = Date.now();

// ---- layer-free pair cover ---------------------------------------------------
// For each B and each of its views: bone-free cell count, cells with no entry in front,
// and per entry X: cells X covers, cells where X is the only entry in front.
const pairs = []; // { a, b, cover, view }
const viewInfo = [];
const hidden = [];
for (let bi = 0; bi < muscles.length; bi++) {
  const area = muscles[bi].region;
  const stats = [];
  for (const vname of areaViews[area]) {
    const view = views.get(vname);
    const { keys, depth } = view.r[bi];
    const { start, who, dep } = view.csr;
    let vis = 0, free = 0;
    const cov = new Map(), sole = new Map();
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], bd = depth[i];
      if (view.bone[k] < bd - EPS) continue;
      vis++;
      let n = 0, only = -1;
      for (let at = start[k]; at < start[k + 1]; at++) {
        const x = who[at];
        if (x === bi || !(dep[at] < bd - EPS)) continue;
        cov.set(x, (cov.get(x) ?? 0) + 1);
        n++; only = x;
      }
      if (n === 0) free++;
      else if (n === 1) sole.set(only, (sole.get(only) ?? 0) + 1);
    }
    stats.push({ vname, vis, raw: keys.length, free, cov, sole });
  }
  const maxVis = Math.max(0, ...stats.map((s) => s.vis));
  const cand = stats.filter((s) => s.vis >= MIN_CELLS && s.vis >= VIEW_AREA_FRACTION * maxVis);
  viewInfo[bi] = { maxVis, views: stats.map((s) => `${s.vname}:${s.vis}/${s.raw}`).join(' '), cand: cand.map((s) => s.vname) };
  if (!cand.length) hidden.push(muscles[bi].id); // behind bone from every view: never visible, layer cannot matter
  const coverers = new Set(cand.flatMap((s) => [...s.cov.keys()]));
  for (const ai of coverers) {
    let best = null, bestExp = -1;
    for (const s of cand) {
      const exp = (s.free + (s.sole.get(ai) ?? 0)) / s.vis;
      if (exp > bestExp + 1e-9 || (Math.abs(exp - bestExp) < 1e-9 && s.vis > best.vis)) { best = s; bestExp = exp; }
    }
    const c = (best.cov.get(ai) ?? 0) / best.vis;
    if (c >= WARN_AT) pairs.push({ ai, bi, cover: c, view: best.vname });
  }
}
const tPairs = Date.now();

// ---- classify against a layer table ------------------------------------------
function classify(layerOf) {
  const maxLayer = {};
  muscles.forEach((m, i) => { maxLayer[m.region] = Math.max(maxLayer[m.region] ?? 1, layerOf[i]); });
  const depth = (i) => (maxLayer[muscles[i].region] <= 1 ? 1 : (layerOf[i] - 1) / (maxLayer[muscles[i].region] - 1));
  const allow = new Map(ALLOW.map(([a, b, why]) => [`${a}>${b}`, why]));
  const used = new Set();
  const out = { violations: [], warnings: [], allowed: [], unusedAllow: [] };
  for (const p of pairs) {
    const A = muscles[p.ai], B = muscles[p.bi];
    const same = A.region === B.region;
    const bad = same ? layerOf[p.ai] >= layerOf[p.bi] : depth(p.ai) >= depth(p.bi);
    if (!bad) continue;
    const row = {
      a: A.id, b: B.id, cover: p.cover, view: p.view, same,
      la: `${A.region}:${layerOf[p.ai]}`, lb: `${B.region}:${layerOf[p.bi]}`, da: depth(p.ai), db: depth(p.bi),
    };
    const key = `${A.id}>${B.id}`;
    if (allow.has(key)) { used.add(key); out.allowed.push({ ...row, why: allow.get(key) }); }
    else if (p.cover >= FAIL_AT) out.violations.push(row);
    else out.warnings.push(row);
  }
  for (const key of allow.keys()) if (!used.has(key)) out.unusedAllow.push(key);
  for (const list of [out.violations, out.warnings, out.allowed]) list.sort((p, q) => q.cover - p.cover);
  return out;
}
const fmt = (r) => `${r.cover.toFixed(2)} ${r.view.padEnd(10)} ${r.a} (${r.la}${r.same ? '' : ` d${r.da.toFixed(2)}`}) covers ${r.b} (${r.lb}${r.same ? '' : ` d${r.db.toFixed(2)}`})`;
const baseLayers = muscles.map((m) => m.layer);
const idx = (id) => { const i = muscles.findIndex((m) => m.id === id); if (i < 0) throw new Error(`no entry ${id}`); return i; };

const mem = () => `${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MiB`;
const timing = () => `time: raster ${((tRaster - t0) / 1000).toFixed(1)} s, pairs ${((tPairs - tRaster) / 1000).toFixed(1)} s, total ${((Date.now() - t0) / 1000).toFixed(1)} s; rss ${mem()}`;

if (selfTest) {
  let bad = 0;
  const base = classify(baseLayers);
  if (base.violations.length) { bad++; console.log(`FAIL  real table has ${base.violations.length} violation(s)`); }
  else console.log('PASS  real table: 0 violations');
  for (const [what, edits, [ea, eb]] of INJECTIONS) {
    const layers = baseLayers.slice();
    for (const [id, l] of Object.entries(edits)) layers[idx(id)] = l;
    const res = classify(layers);
    const hit = res.violations.find((v) => v.a === ea && v.b === eb);
    if (hit) console.log(`PASS  ${what}: ${fmt(hit)}`);
    else {
      bad++;
      console.log(`FAIL  ${what}: expected ${ea} > ${eb}; got ${res.violations.slice(0, 3).map(fmt).join(' | ') || 'no violations'}`);
    }
  }
  console.log(timing());
  process.exit(bad ? 1 : 0);
}

const res = classify(baseLayers);
if (entryDebug) {
  const i = idx(entryDebug);
  console.log(`${entryDebug}: views ${viewInfo[i].views}; candidates ${viewInfo[i].cand.join(',')}`);
  for (const p of pairs.filter((p) => p.bi === i || p.ai === i).sort((p, q) => q.cover - p.cover)) {
    console.log(`  ${p.cover.toFixed(2)} ${p.view.padEnd(10)} ${muscles[p.ai].id} (${muscles[p.ai].region}:${muscles[p.ai].layer}) covers ${muscles[p.bi].id} (${muscles[p.bi].region}:${muscles[p.bi].layer})`);
  }
}
for (const r of res.violations) console.log(`FAIL  ${fmt(r)}`);
for (const r of res.warnings) console.log(`WARN  ${fmt(r)}`);
for (const r of res.allowed) console.log(`ALLOW ${fmt(r)} -- ${r.why}`);
for (const key of res.unusedAllow) console.log(`NOTE  allow-list entry ${key} is not needed any more`);
if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify(pairs.map((p) => ({ a: muscles[p.ai].id, b: muscles[p.bi].id, cover: +p.cover.toFixed(3), view: p.view }))));
}
if (hidden.length) console.log(`NOTE  behind bone from every view (< ${MIN_CELLS} bone-free cells), not audited: ${hidden.join(', ')}`);
console.log(`entries ${muscles.length}, bone nodes ${boneNodes.length}, views ${views.size}, pairs with cover >= ${WARN_AT}: ${pairs.length}; violations ${res.violations.length}, warnings ${res.warnings.length}, allowed ${res.allowed.length}`);
console.log(timing());
process.exit(res.violations.length ? 1 : 0);
