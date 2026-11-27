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
//   The upper arm's medial view also keeps only upper-limb entries and upper-limb bones
//   (VIEW_KEEP): its plane is set by the coracoid origins, which lie medial to the lateral
//   chest wall, so a plane alone let the chest wall and ribs into that view.
// - Bones are occluders: cells of B with bone more than EPS in front are dropped. The app
//   always draws bones, so those cells can never be seen and cover through bone means nothing.
// - The view never depends on the layer table. For a pair (A, B):
//     - B's candidate views are those where its bone-free projected area is at least 0.6 of
//       its largest bone-free area (and at least MIN_CELLS cells).
//     - Among those, take the view where B would be most exposed if A were removed (fraction of
//       bone-free cells with no other entry in front). Ties go to the larger area.
//     - cover(A, B) = the fraction of B's bone-free cells, in that view, with A more than EPS
//       in front.
//   Deliberate leniency: B is judged in the candidate view where it would be most exposed with
//   A removed. So a B that is fully free in one candidate view is never found covered by A in
//   another candidate view, even a larger one; the pair test asks "can B be seen at all once A
//   is gone", not "is B covered from every side".
// - Depth comes from the app itself: classify() builds the catalog with src/data/catalog.ts and
//   uses its depthOf (where the slider fades an entry; 1 for a floor entry) and revealOf (where
//   the slider just uncovers it; what a search pick glides to). There is no second formula here.
//   B's turn is slider = revealOf(B). drawnAtTurnOf(X, B) = depthOf(X) >= revealOf(B) is the one
//   order rule: X is still fully drawn when B is uncovered. Within one area this is
//   layer(X) >= layer(B) (or X floor); across areas X must be strictly shallower to be gone.
// - Pair violations (exit 1): cover >= 0.5 and drawnAtTurnOf(A, B).
//   Warnings (printed, no failure): the same test with 0.25 <= cover < 0.5.
// - Union violations (exit 1): the pair test misses a deep B hidden by several entries that
//   each cover less than half of it. For each B, S = every entry drawnAtTurnOf(X, B), i.e. what is
//   still drawn when the slider makes B's layer the outermost (floor entries are always in S).
//   union(B) = in each candidate view, the fraction of B's bone-free cells with any member of S
//   more than EPS in front; the smallest over the candidate views (the best view the user has at
//   B's turn). Violation when union(B) >= 0.5. Allow-listed coverers of B are not in S.
// - Floor (data/muscles.json `floor: true`: the entry never fades). Measured per muscle M:
//     lies(M) = the largest, over M's candidate views, of the fraction of M's bone-free cells that
//       have another catalog muscle behind M (more than EPS deeper, and in front of the bone at
//       that cell) which is revealed after M (revealOf(X) > revealOf(M)). Only those are muscles a
//       permanent M would newly hide: anything revealed earlier or together with M has its turn
//       while M is drawn anyway. In a limb segment only muscles of the same limb count (the thigh
//       seen behind the hanging forearm is not something the forearm lies on).
//     hides(M) = the entries B revealed after M that M covers by >= 0.5 in the pair test's own view
//       of B (the one candidate view where B is most exposed with M removed, above), i.e. the pair
//       test's verdict that B could not be seen while M stays.
//   M meets the criterion when it is a muscle, lies(M) <= FLOOR_AT and hides(M) is empty.
//   FAIL: floor on a connective entry, on an entry with no candidate view, when hides(M) is not
//     empty, or when lies(M) > FLOOR_AT + FLOOR_TOL (not bone-adjacent). Floor entries also take
//     part in the pair and union tests above at every turn, so what several of them hide together
//     fails the union test.
//   WARN: floor with FLOOR_AT < lies(M) <= FLOOR_AT + FLOOR_TOL; no floor on a muscle above its
//     area's deepest layer that meets the criterion with lies(M) <= FLOOR_AT - FLOOR_TOL. Between
//     FLOOR_AT - FLOOR_TOL and FLOOR_AT + FLOOR_TOL the flag is a judgment call (anatomy decides).
//   The deepest layer of an area never fades, so its entries are never flagged and never warned.
//   FLOOR_ALLOW exempts a listed floor entry from the lies(M) limit only, with a reason.
//   NOTE (no failure): an unflagged muscle that meets the criterion alone but would make some entry
//     fail the union test together with the floor entries (it is left without floor).
// - ALLOW lists pairs judged acceptable, each with a reason; they are printed, not failed.
//   An entry ['*', B, why] exempts B from the union test only.
// - --self-test applies known-wrong layer and floor edits (INJECTIONS) and checks that each one
//   fails (or warns) on the expected pair, union or floor entry, and that the real table passes.
// - --floor-table prints lies(M), its view and hides(M) for every muscle (for review).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { buildCatalog } from '../src/data/catalog.ts';

const CELL = 0.003; // 3 mm grid
const EPS = 0.002; // 2 mm depth tolerance: touching surfaces do not count as cover
const FAIL_AT = 0.5;
const WARN_AT = 0.25;
const MIN_CELLS = 8; // ~0.7 cm^2; below this a view is too coarse to judge at 3 mm
const VIEW_AREA_FRACTION = 0.6;
const CLIP_MARGIN = 0.01;
const FLOOR_AT = 0.3; // lies(M) at most this: bone-adjacent (see the header)
const FLOOR_TOL = 0.05; // judgment band around FLOOR_AT

// [A, B or [B...], why it is acceptable]. The allowed A is also left out of B's union set.
const ALLOW = [
  // Union test, round 4. The two entries below each push a neighbour's union just over FAIL_AT
  // with cells where the two meshes interpenetrate. Counting only cells where the coverer lies
  // clearly in front (B's near surface not inside the coverer's slab or within EPS behind it),
  // the unions are 0.13 (geniohyoid) and 0.19 (extensor digiti minimi).
  // Floor of the mouth, seen from below: anatomically geniohyoid lies below genioglossus. In the
  // mesh the thin geniohyoid sheet (y 149.7-150.4 cm at the midline) sits inside the genioglossus
  // volume (y 149.3-152.9 cm); in all 14 of the 30 cells where genioglossus is "in front", the
  // geniohyoid surface is inside the genioglossus slab.
  ['genioglossus', 'geniohyoid', 'interpenetrating meshes: the geniohyoid sheet lies inside the genioglossus volume (14/14 cells); anatomically it is below genioglossus'],
  // Superficial extensors side by side (textbook: same layer). ED's ulnar edge and EDM's radial
  // edge interpenetrate: in 66 of the 106 cells where ED is "in front", EDM's surface is inside
  // ED's slab or within EPS behind it.
  ['extensor-digitorum', 'extensor-digiti-minimi', 'coincident meshes along the shared edge (66/106 cells); side-by-side superficial extensors'],
];

// [M, why]: floor entries exempt from the lies(M) limit only (they must still hide nothing, alone
// or together, and pass every other test). Printed as ALLOW.
const FLOOR_ALLOW = [
  // The deepest layer of the chest wall, between the ribs. Everything counted behind it (0.54 of
  // its 0.56, lateral view) is the diaphragm dome seen through the empty pleural cavity: the lungs
  // are not in the model, so the ray from the side crosses the cavity onto the dome. It lies on
  // nothing but ribs and the cavity; it hides no entry (the diaphragm is judged from the front,
  // back and below, where its union stays under FAIL_AT).
  ['innermost-intercostal-muscles', 'the only muscle behind it is the diaphragm dome across the pleural cavity (lungs are not modelled); deepest chest-wall layer between the ribs'],
];

// Upper-limb structures kept in the upper arm's medial view (trunk entries and trunk bone dropped).
const UPPER_LIMB_AREAS = ['shoulder', 'upper-arm', 'forearm', 'hand'];
const UPPER_LIMB_BONE = /^b:(Clavicle|Scapula|Humerus|Radius|Ulna|Scaphoid|Lunate|Triquetrum|Pisiform|Trapezium|Trapezoid|Capitate|Hamate)\b|metacarpal bone|of hand\./;
const VIEW_KEEP = { 'upper-arm:med*': { areas: UPPER_LIMB_AREAS, bone: UPPER_LIMB_BONE } };

// Known-wrong edits for --self-test: [description, {id: layer | {layer?, floor?}}, [A, B]].
// Expected: [A, B] a pair violation; ['*', B] B fails the union test; ['floor', M] a floor
// failure on M; ['floor?', M] a floor warning on M.
// Dropped in round 4: 'triceps under brachialis' (triceps -> upper-arm 3). It used to fail on
// triceps over coracobrachialis 1.00 (post), only because the chest wall polluted the upper
// arm's medial view, so the back was coracobrachialis' least-covered view. With the medial view
// clipped to the upper limb, coracobrachialis is fully visible from the medial side and
// brachialis is judged from the front, where triceps lies behind it: triceps deeper than both
// hides neither at their turn, so the audit has no cover to measure (it finds wrong covers,
// not muscles placed too deep).
const INJECTIONS = [
  ['biceps under brachialis', { 'biceps-brachii': 3 }, ['biceps-brachii', 'brachialis']],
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
  // cross area: trapezius (back 1, depth 0) over supraspinatus moved to shoulder 1 (depth 0).
  // Equal depth must fail; this is the case a '>' instead of '>=' would let through.
  ['supraspinatus = trapezius depth (cross area)', { supraspinatus: 1 }, ['trapezius', 'supraspinatus']],
  // union: no single entry covers half of these deep muscles, together they hide them
  ['FPL -> forearm 1', { 'flexor-pollicis-longus': 1 }, ['*', 'flexor-pollicis-longus']],
  ['pronator quadratus -> forearm 1', { 'pronator-quadratus': 1 }, ['*', 'pronator-quadratus']],
  // D2: the rotatores slab lies behind (posterior to) multifidus; the textbook order must fail.
  ['multifidus above rotatores (textbook order)', { 'multifidus-thoracis': 6, rotatores: 7 }, ['rotatores', 'multifidus-thoracis']],
  // floor: outer muscles are not bone-adjacent
  ['floor on FCU (outer forearm flexor)', { 'flexor-carpi-ulnaris': { floor: true } }, ['floor', 'flexor-carpi-ulnaris']],
  ['floor on pronator teres', { 'pronator-teres': { floor: true } }, ['floor', 'pronator-teres']],
  ['floor on an erector strip (iliocostalis lumborum)', { 'iliocostalis-lumborum': { floor: true } }, ['floor', 'iliocostalis-lumborum']],
  ['floor on TFL', { 'tensor-fasciae-latae': { floor: true } }, ['floor', 'tensor-fasciae-latae']],
  ['floor on a connective entry (iliotibial tract)', { 'iliotibial-tract': { floor: true } }, ['floor', 'iliotibial-tract']],
  // floor: lies on bone, but would hide what comes after it
  ['floor on masseter (hides lateral pterygoid)', { masseter: { floor: true } }, ['floor', 'masseter']],
  // a floor entry is drawn at every turn: the pair test must see it (magnus 3 < minimus 4 otherwise)
  ['floor on adductor magnus: pair test', { 'adductor-magnus': { floor: true } }, ['adductor-magnus', 'adductor-minimus']],
  // ... and so must the union test: FPL next to FDP hides pronator quadratus at the end
  ['floor on FPL: union test', { 'flexor-pollicis-longus': { floor: true } }, ['*', 'pronator-quadratus']],
  // a missing floor flag on a bone-adjacent muscle is reported
  ['no floor on FDP', { 'flexor-digitorum-profundus': { floor: false } }, ['floor?', 'flexor-digitorum-profundus']],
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
const EMPTY = new Float32Array(0);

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
const views = new Map(); // name -> { dir, near, keep, r: [sparse per entry], bone: Float32Array, csr }
function viewFor(area, v) {
  const name = v.endsWith('*') ? `${area}:${v}` : v;
  if (!views.has(name)) views.set(name, { name, dir: v.replace('*', ''), near: nearPlane(area, v), keep: VIEW_KEEP[`${area}:${v}`] });
  return name;
}
const areaViews = {};
for (const area of Object.keys(AREA_VIEWS)) areaViews[area] = AREA_VIEWS[area].map((v) => viewFor(area, v));
for (const key of Object.keys(VIEW_KEEP)) if (!views.has(key)) throw new Error(`VIEW_KEEP names unknown view ${key}`);

for (const view of views.values()) {
  const keepEntry = (i) => !view.keep || view.keep.areas.includes(muscles[i].region);
  view.r = entryTris.map((tris, i) => sparse(keepEntry(i) ? tris : EMPTY, view.dir, view.near));
  view.bone = new Float32Array(N * N).fill(Infinity);
  const bones = view.keep ? worldTriangles(boneNodes.filter((n) => view.keep.bone.test(n.getExtras().src))) : boneTris;
  rasterInto(bones, view.dir, view.near, view.bone, null);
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

// ---- layer-free measurements ---------------------------------------------------
// For each entry and each of its views: bone-free cell count, cells with no entry in front, and
// per entry X: cells X covers, cells where X is the only entry in front. For the candidate views
// also, per bone-free cell, the entries in front (union test) and the muscles behind (floor).
const isMuscle = muscles.map((m) => m.kind === 'muscle');
// Limb segments: only muscles of the same limb can be what the segment lies on.
const LIMB_OF = {
  shoulder: 'upper', 'upper-arm': 'upper', forearm: 'upper', hand: 'upper',
  hip: 'lower', thigh: 'lower', leg: 'lower', foot: 'lower',
};
const SEGMENTS = new Set(['upper-arm', 'forearm', 'hand', 'thigh', 'leg', 'foot']);
const sameBodyPart = (x, m) => !SEGMENTS.has(muscles[m].region) || LIMB_OF[muscles[x].region] === LIMB_OF[muscles[m].region];

const pairs = []; // { ai, bi, cover, view }
const viewInfo = [];
const hidden = []; // { id, why }: no candidate view, so neither test can judge the entry
const judged = []; // per entry: candidate views (see above)
for (let bi = 0; bi < muscles.length; bi++) {
  const area = muscles[bi].region;
  const stats = [];
  for (const vname of areaViews[area]) {
    const view = views.get(vname);
    const { keys, depth } = view.r[bi];
    const { start, who, dep } = view.csr;
    let vis = 0, free = 0;
    const cov = new Map(), sole = new Map();
    const cellStart = [0], cellCov = [], backStart = [0], cellBack = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], bd = depth[i], bone = view.bone[k];
      if (bone < bd - EPS) continue;
      vis++;
      let n = 0, only = -1;
      for (let at = start[k]; at < start[k + 1]; at++) {
        const x = who[at];
        if (x === bi) continue;
        const d = dep[at];
        if (d < bd - EPS) {
          cov.set(x, (cov.get(x) ?? 0) + 1);
          cellCov.push(x);
          n++; only = x;
        } else if (d > bd + EPS && d < bone - EPS && isMuscle[x] && sameBodyPart(x, bi)) cellBack.push(x);
      }
      cellStart.push(cellCov.length);
      backStart.push(cellBack.length);
      if (n === 0) free++;
      else if (n === 1) sole.set(only, (sole.get(only) ?? 0) + 1);
    }
    stats.push({ vname, vis, raw: keys.length, free, cov, sole, cellStart, cellCov, backStart, cellBack });
  }
  const maxVis = Math.max(0, ...stats.map((s) => s.vis));
  const cand = stats.filter((s) => s.vis >= MIN_CELLS && s.vis >= VIEW_AREA_FRACTION * maxVis);
  viewInfo[bi] = { maxVis, views: stats.map((s) => `${s.vname}:${s.vis}/${s.raw}`).join(' '), cand: cand.map((s) => s.vname) };
  judged[bi] = cand.map((s) => ({
    vname: s.vname, vis: s.vis, cov: s.cov,
    start: Int32Array.from(s.cellStart), covWho: Int32Array.from(s.cellCov),
    backStart: Int32Array.from(s.backStart), backWho: Int32Array.from(s.cellBack),
  }));
  if (!cand.length) {
    // never judged: report why. Too small = under MIN_CELLS cells even ignoring bone, in every view.
    // behind bone = bone hides more than half of it in every view large enough to judge
    const big = stats.filter((s) => s.raw >= MIN_CELLS);
    const why = !big.length ? 'too small (under MIN_CELLS cells in every view, bone or not)'
      : big.every((s) => s.vis < s.raw / 2) ? 'behind bone (bone hides more than half of it in every view of MIN_CELLS cells or more)'
        : 'small and partly behind bone (under MIN_CELLS bone-free cells, but bone hides less than half of it in some view)';
    hidden.push({ id: muscles[bi].id, why: `${why}; bone-free/projected cells: ${viewInfo[bi].views}` });
  }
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

// ---- classify against a layer table and floor flags ---------------------------------
const idx = (id) => { const i = muscles.findIndex((m) => m.id === id); if (i < 0) throw new Error(`no entry ${id}`); return i; };
// allow-list keys `${A}>${B}` (B = '*' never; A = '*' exempts B from the union test)
const floorAllow = new Map(FLOOR_ALLOW.map(([id, why]) => (idx(id), [id, why])));
const allow = new Map();
for (const [a, bs, why] of ALLOW) {
  for (const b of [bs].flat()) {
    if (a !== '*') idx(a);
    idx(b);
    allow.set(`${a}>${b}`, why);
  }
}

/** lies(M) (header) for the given reveal positions: { lies, view } or null when M is not judged. */
function liesOf(mi, reveal) {
  if (!judged[mi].length) return null;
  let worst = { lies: -1, view: '' };
  for (const v of judged[mi]) {
    let n = 0;
    for (let c = 0; c < v.vis; c++) {
      for (let at = v.backStart[c]; at < v.backStart[c + 1]; at++) if (reveal[v.backWho[at]] > reveal[mi]) { n++; break; }
    }
    if (n / v.vis > worst.lies) worst = { lies: n / v.vis, view: v.vname };
  }
  return worst;
}

/**
 * hides(M) (header): entries revealed after M that the pair test says M hides (cover >= FAIL_AT in
 * the pair test's own view of B), i.e. what M would hide on its own if it stayed to the end.
 */
function hidesOf(mi, reveal) {
  return pairs.filter((p) => p.ai === mi && reveal[p.bi] > reveal[mi] && p.cover >= FAIL_AT)
    .map((p) => ({ b: muscles[p.bi].id, cover: p.cover, view: p.view }))
    .sort((p, q) => q.cover - p.cover);
}

/** union(B) for the member flags inS: the smallest, over B's candidate views, cover by any member. */
function unionCover(bi, inS) {
  let best = null;
  for (const v of judged[bi]) {
    let n = 0;
    for (let c = 0; c < v.vis; c++) {
      for (let at = v.start[c]; at < v.start[c + 1]; at++) if (inS[v.covWho[at]]) { n++; break; }
    }
    if (!best || n / v.vis < best.cover) best = { cover: n / v.vis, v };
  }
  return best;
}

function classify(layerOf, floorOf) {
  const cat = buildCatalog(muscles.map((m, i) => ({ ...m, layer: layerOf[i], floor: floorOf[i] || undefined })), []);
  const depth = cat.muscles.map((m) => cat.depthOf(m));
  const reveal = cat.muscles.map((m) => cat.revealOf(m));
  // The one order rule: x is still fully drawn when the slider just uncovers b.
  const drawnAtTurnOf = (x, b) => depth[x] >= reveal[b];
  const tag = (i) => `${muscles[i].region}:${layerOf[i]}${floorOf[i] ? 'F' : ''}`;
  const used = new Set();
  const out = {
    violations: [], warnings: [], allowed: [], union: [], unionAllowed: [], unionOf: [], unusedAllow: [],
    floorFail: [], floorWarn: [], floorHeld: [], floorAllowed: [], floor: [],
  };
  for (const p of pairs) {
    const A = muscles[p.ai], B = muscles[p.bi];
    if (!drawnAtTurnOf(p.ai, p.bi)) continue;
    const row = {
      a: A.id, b: B.id, cover: p.cover, view: p.view, same: A.region === B.region,
      la: tag(p.ai), lb: tag(p.bi), da: depth[p.ai], db: reveal[p.bi],
    };
    const key = `${A.id}>${B.id}`;
    if (allow.has(key)) { used.add(key); out.allowed.push({ ...row, why: allow.get(key) }); }
    else if (p.cover >= FAIL_AT) out.violations.push(row);
    else out.warnings.push(row);
  }
  // union test
  const inS = new Uint8Array(muscles.length);
  const fillS = (bi, extra = -1) => {
    for (let x = 0; x < muscles.length; x++) {
      inS[x] = x !== bi && (drawnAtTurnOf(x, bi) || x === extra) && !allow.has(`${muscles[x].id}>${muscles[bi].id}`) ? 1 : 0;
    }
  };
  for (let bi = 0; bi < muscles.length; bi++) {
    if (!judged[bi].length) continue;
    const B = muscles[bi];
    fillS(bi);
    const best = unionCover(bi, inS);
    out.unionOf[bi] = { cover: best.cover, view: best.v.vname };
    if (best.cover < FAIL_AT) continue;
    // largest contributors in that view, for the report
    const count = new Map();
    for (let at = 0; at < best.v.covWho.length; at++) if (inS[best.v.covWho[at]]) count.set(best.v.covWho[at], (count.get(best.v.covWho[at]) ?? 0) + 1);
    const top = [...count].sort((p, q) => q[1] - p[1]).slice(0, 4)
      .map(([x, n]) => `${muscles[x].id} (${tag(x)}) ${(n / best.v.vis).toFixed(2)}`);
    const row = { a: '*', b: B.id, cover: best.cover, view: best.v.vname, lb: tag(bi), top };
    const key = `*>${B.id}`;
    if (allow.has(key)) { used.add(key); out.unionAllowed.push({ ...row, why: allow.get(key) }); }
    else out.union.push(row);
  }
  /** Entries whose union test would newly fail if M stayed to the end (M added to their sets). */
  const unionHidesIfFloor = (mi) => {
    const hit = [];
    for (let bi = 0; bi < muscles.length; bi++) {
      if (bi === mi || !judged[bi].length || drawnAtTurnOf(mi, bi) || !(reveal[bi] > reveal[mi])) continue;
      if (out.unionOf[bi].cover >= FAIL_AT || allow.has(`*>${muscles[bi].id}`)) continue;
      fillS(bi, mi);
      const u = unionCover(bi, inS);
      if (u.cover >= FAIL_AT) hit.push({ b: muscles[bi].id, cover: u.cover, view: u.v.vname });
    }
    return hit;
  };
  // floor
  for (let mi = 0; mi < muscles.length; mi++) {
    const M = muscles[mi];
    const flagged = !!floorOf[mi];
    // revealOf 1 = the area's deepest layer, which never fades: floor would change nothing there.
    if (!flagged && (M.kind !== 'muscle' || reveal[mi] >= 1)) continue;
    const l = liesOf(mi, reveal);
    const row = { id: M.id, tag: tag(mi), lies: l?.lies ?? null, view: l?.view ?? '', hides: l ? hidesOf(mi, reveal) : [] };
    const hidesTxt = (h) => h.map((x) => `${x.b} ${x.cover.toFixed(2)} (${x.view})`).join(', ');
    if (flagged) {
      out.floor.push(row);
      if (M.kind !== 'muscle') out.floorFail.push({ ...row, why: 'floor on a connective entry (muscles only)' });
      else if (!l) out.floorFail.push({ ...row, why: 'floor on an entry no view can judge (no candidate view)' });
      else if (row.hides.length) out.floorFail.push({ ...row, why: `stays to the end and hides ${hidesTxt(row.hides)}` });
      else if (l.lies > FLOOR_AT && floorAllow.has(M.id)) out.floorAllowed.push({ ...row, why: `lies ${l.lies.toFixed(2)} (${l.view}) -- ${floorAllow.get(M.id)}` });
      else if (l.lies > FLOOR_AT + FLOOR_TOL) out.floorFail.push({ ...row, why: `not bone-adjacent: ${l.lies.toFixed(2)} of it lies over muscles revealed after it (${l.view}), limit ${(FLOOR_AT + FLOOR_TOL).toFixed(2)}` });
      else if (l.lies > FLOOR_AT) out.floorWarn.push({ ...row, why: `floor at lies ${l.lies.toFixed(2)} (${l.view}), above ${FLOOR_AT}` });
      continue;
    }
    if (M.kind !== 'muscle' || !l || l.lies > FLOOR_AT - FLOOR_TOL || row.hides.length) continue;
    // Meets the criterion on its own; it must also not hide anything together with the floor entries.
    const together = unionHidesIfFloor(mi);
    if (together.length) { out.floorHeld.push({ ...row, why: `with the floor entries it would hide ${hidesTxt(together)} (union)` }); continue; }
    out.floorWarn.push({ ...row, why: `meets the floor criterion (lies ${l.lies.toFixed(2)}, ${l.view}; hides nothing) but is not flagged: it vanishes before the slider ends` });
  }
  for (const key of allow.keys()) if (!used.has(key)) out.unusedAllow.push(key);
  for (const id of floorAllow.keys()) if (!out.floorAllowed.some((r) => r.id === id)) out.unusedAllow.push(`floor ${id}`);
  for (const list of [out.violations, out.warnings, out.allowed, out.union, out.unionAllowed]) list.sort((p, q) => q.cover - p.cover);
  out.reveal = reveal;
  return out;
}
const fmt = (r) => (r.a === '*'
  ? `${r.cover.toFixed(2)} ${r.view.padEnd(10)} union of entries drawn at its turn covers ${r.b} (${r.lb}) in its best candidate view; largest: ${r.top.join(', ')}`
  : `${r.cover.toFixed(2)} ${r.view.padEnd(10)} ${r.a} (${r.la}${r.same ? '' : ` d${r.da.toFixed(2)}`}) covers ${r.b} (${r.lb}${r.same ? '' : ` d${r.db.toFixed(2)}`})`);
const fmtFloor = (r) => `floor ${r.id} (${r.tag}): ${r.why}`;
const baseLayers = muscles.map((m) => m.layer);
const baseFloor = muscles.map((m) => m.floor === true);
const failures = (res) => [...res.violations, ...res.union, ...res.floorFail];
const fmtAny = (r) => (r.why !== undefined && r.tag !== undefined ? fmtFloor(r) : fmt(r));

const mem = () => `${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MiB`;
const timing = () => `time: raster ${((tRaster - t0) / 1000).toFixed(1)} s, pairs ${((tPairs - tRaster) / 1000).toFixed(1)} s, total ${((Date.now() - t0) / 1000).toFixed(1)} s; rss ${mem()}`;

if (selfTest) {
  let bad = 0;
  const base = classify(baseLayers, baseFloor);
  const baseFails = failures(base);
  if (baseFails.length) {
    bad++;
    console.log(`FAIL  real table: ${base.violations.length} pair, ${base.union.length} union, ${base.floorFail.length} floor violation(s)`);
    for (const r of baseFails) console.log(`      ${fmtAny(r)}`);
  } else console.log('PASS  real table: 0 pair violations, 0 union violations, 0 floor violations');
  for (const [what, edits, [ea, eb]] of INJECTIONS) {
    const layers = baseLayers.slice();
    const floor = baseFloor.slice();
    for (const [id, e] of Object.entries(edits)) {
      if (typeof e === 'number') layers[idx(id)] = e;
      else {
        if (e.layer !== undefined) layers[idx(id)] = e.layer;
        if (e.floor !== undefined) floor[idx(id)] = e.floor;
      }
    }
    const res = classify(layers, floor);
    const hit = ea === '*' ? res.union.find((v) => v.b === eb)
      : ea === 'floor' ? res.floorFail.find((v) => v.id === eb)
        : ea === 'floor?' ? res.floorWarn.find((v) => v.id === eb)
          : res.violations.find((v) => v.a === ea && v.b === eb);
    if (hit) console.log(`PASS  ${what}: ${ea === 'floor?' ? 'WARN ' : ''}${fmtAny(hit)}`);
    else {
      bad++;
      const got = failures(res).slice(0, 3).map(fmtAny).join(' | ') || 'no violations';
      const want = ea === '*' ? `union over ${eb}` : ea === 'floor' ? `floor failure on ${eb}` : ea === 'floor?' ? `floor warning on ${eb}` : `${ea} > ${eb}`;
      console.log(`FAIL  ${what}: expected ${want}; got ${got}`);
    }
  }
  console.log(timing());
  process.exit(bad ? 1 : 0);
}

const res = classify(baseLayers, baseFloor);
if (entryDebug) {
  const i = idx(entryDebug);
  const u = res.unionOf[i];
  const l = liesOf(i, res.reveal);
  console.log(`${entryDebug}: views ${viewInfo[i].views}; candidates ${viewInfo[i].cand.join(',')}; union ${u ? `${u.cover.toFixed(2)} (${u.view})` : 'not judged'}; lies ${l ? `${l.lies.toFixed(2)} (${l.view})` : 'not judged'}`);
  for (const p of pairs.filter((p) => p.bi === i || p.ai === i).sort((p, q) => q.cover - p.cover)) {
    console.log(`  ${p.cover.toFixed(2)} ${p.view.padEnd(10)} ${muscles[p.ai].id} (${muscles[p.ai].region}:${muscles[p.ai].layer}) covers ${muscles[p.bi].id} (${muscles[p.bi].region}:${muscles[p.bi].layer})`);
  }
}
if (args.includes('--floor-table')) {
  for (let mi = 0; mi < muscles.length; mi++) {
    if (!isMuscle[mi]) continue;
    const l = liesOf(mi, res.reveal);
    const h = l ? hidesOf(mi, res.reveal) : [];
    console.log(`TABLE ${(l ? l.lies.toFixed(2) : ' -- ').padEnd(5)} ${(l?.view ?? '').padEnd(11)} ${`${muscles[mi].region}:${muscles[mi].layer}${baseFloor[mi] ? 'F' : ''}`.padEnd(17)} ${muscles[mi].id.padEnd(44)} ${h.map((x) => `hides ${x.b} ${x.cover.toFixed(2)} (${x.view})`).join(', ')}`);
  }
}
for (const r of res.violations) console.log(`FAIL  ${fmt(r)}`);
for (const r of res.union) console.log(`FAIL  ${fmt(r)}`);
for (const r of res.floorFail) console.log(`FAIL  ${fmtFloor(r)}`);
for (const r of res.warnings) console.log(`WARN  ${fmt(r)}`);
for (const r of res.floorWarn) console.log(`WARN  ${fmtFloor(r)}`);
for (const r of res.allowed) console.log(`ALLOW ${fmt(r)} -- ${r.why}`);
for (const r of res.unionAllowed) console.log(`ALLOW ${fmt(r)} -- ${r.why}`);
for (const r of res.floorAllowed) console.log(`ALLOW ${fmtFloor(r)}`);
for (const key of res.unusedAllow) console.log(`NOTE  allow-list entry ${key} is not needed any more`);
for (const r of res.floorHeld) console.log(`NOTE  ${fmtFloor(r)}; left without floor`);
if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify(pairs.map((p) => ({ a: muscles[p.ai].id, b: muscles[p.bi].id, cover: +p.cover.toFixed(3), view: p.view }))));
}
if (hidden.length) {
  console.log(`NOTE  ${hidden.length} entries have no candidate view (under MIN_CELLS = ${MIN_CELLS} bone-free cells in every view) and are not audited:`);
  for (const h of hidden) console.log(`        ${h.id}: ${h.why}`);
}
const floorByArea = {};
for (const r of res.floor) floorByArea[r.tag.split(':')[0]] = (floorByArea[r.tag.split(':')[0]] ?? 0) + 1;
console.log(`floor: ${res.floor.length} entries (${Object.entries(floorByArea).map(([a, n]) => `${a} ${n}`).join(', ')}); FLOOR_AT ${FLOOR_AT} +/- ${FLOOR_TOL}`);
console.log(`entries ${muscles.length}, bone nodes ${boneNodes.length}, views ${views.size}, pairs with cover >= ${WARN_AT}: ${pairs.length}; `
  + `pair violations ${res.violations.length}, union violations ${res.union.length}, floor violations ${res.floorFail.length}, `
  + `warnings ${res.warnings.length + res.floorWarn.length}, allowed ${res.allowed.length + res.unionAllowed.length + res.floorAllowed.length}`);
console.log(timing());
process.exit(failures(res).length ? 1 : 0);
