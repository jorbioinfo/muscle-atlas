// Structural + geometric checks for public/models/body.glb (Task 2).
//
// Usage: node tools/check-glb.mjs public/models/body.glb
//          [--inventory assets-src/inventory.json] [--manifest assets-src/export-manifest.json]
//
// Exits 1 if any check fails. The source comparisons need the git-ignored
// assets-src/ files; when they are missing those checks FAIL unless
// --no-source is given (then they are reported as SKIPPED).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const args = process.argv.slice(2);
const opt = (flag, dflt) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : dflt;
};
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'public/models/body.glb';
const inventoryPath = opt('--inventory', 'assets-src/inventory.json');
const manifestPath = opt('--manifest', 'assets-src/export-manifest.json');
const noSource = args.includes('--no-source');

const MAX_BYTES = 80 * 1024 * 1024;
const MAX_TRIS = 3_000_000;
const TOL = 0.002; // 2 mm
const NAMED = [
  'Flexor digitorum profundus',
  'Latissimus dorsi muscle',
  'Supraspinatus muscle',
  'Infraspinatus muscle',
  'Brachialis muscle',
  'Brachioradialis muscle',
  'Serratus anterior muscle',
  'Rhomboid major muscle',
  'Descending part of trapezius muscle',
  'Humero-ulnar head of flexor digitorum superficialis',
];

let failures = 0;
const pass = (msg) => console.log(`PASS  ${msg}`);
const fail = (msg) => { failures++; console.log(`FAIL  ${msg}`); };
const check = (ok, msg) => (ok ? pass(msg) : fail(msg));
const fmt = (v) => `[${v.map((x) => x.toFixed(4)).join(', ')}]`;

// ---- load ------------------------------------------------------------------
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const bytes = fs.statSync(file).size;
const doc = await io.read(file);
const root = doc.getRoot();

// ---- per-node geometry in world space -------------------------------------
const mul = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const det3 = (m) =>
  m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
// normal matrix = inverse-transpose of upper 3x3 (row-major result n[r][c])
function normalMatrix(m) {
  const a = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]];
  const d = det3(m);
  const cof = (r, c) => {
    const rr = [0, 1, 2].filter((x) => x !== r);
    const cc = [0, 1, 2].filter((x) => x !== c);
    const v = a[rr[0]][cc[0]] * a[rr[1]][cc[1]] - a[rr[0]][cc[1]] * a[rr[1]][cc[0]];
    return ((r + c) % 2 ? -v : v) / d;
  };
  return [0, 1, 2].map((r) => [0, 1, 2].map((c) => cof(r, c)));
}

const nodes = new Map(); // name -> info
let totalTris = 0;
const sceneMin = [Infinity, Infinity, Infinity];
const sceneMax = [-Infinity, -Infinity, -Infinity];
const nonMeshNodes = [];
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) { nonMeshNodes.push(node.getName()); continue; }
  const m = node.getWorldMatrix();
  const nm = normalMatrix(m);
  const info = {
    name: node.getName(), extras: node.getExtras(), det: det3(m),
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
    tris: 0, volume: 0, normalDot: 0, materials: new Set(),
  };
  const tmp = [0, 0, 0];
  const prims = [];
  for (const prim of mesh.listPrimitives()) {
    info.materials.add(prim.getMaterial()?.getName() ?? '(none)');
    const pos = prim.getAttribute('POSITION');
    const nor = prim.getAttribute('NORMAL');
    const idx = prim.getIndices();
    const P = [];
    const N = [];
    for (let i = 0; i < pos.getCount(); i++) {
      const w = mul(m, pos.getElement(i, tmp));
      P.push(w);
      for (let k = 0; k < 3; k++) { info.min[k] = Math.min(info.min[k], w[k]); info.max[k] = Math.max(info.max[k], w[k]); }
      if (nor) {
        const n = nor.getElement(i, tmp);
        N.push([0, 1, 2].map((r) => nm[r][0] * n[0] + nm[r][1] * n[1] + nm[r][2] * n[2]));
      }
    }
    const count = idx ? idx.getCount() : pos.getCount();
    const I = (j) => (idx ? idx.getScalar(j) : j);
    for (let j = 0; j + 2 < count; j += 3) {
      const a = P[I(j)], b = P[I(j + 1)], c = P[I(j + 2)];
      info.volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    info.tris += Math.floor(count / 3);
    prims.push({ P, N });
  }
  // mean dot(normal, vertex - centroid)
  let cx = 0, cy = 0, cz = 0, nv = 0;
  for (const { P } of prims) for (const p of P) { cx += p[0]; cy += p[1]; cz += p[2]; nv++; }
  const c = [cx / nv, cy / nv, cz / nv];
  let dsum = 0, dn = 0;
  for (const { P, N } of prims) {
    for (let i = 0; i < N.length; i++) {
      const n = N[i], p = P[i];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      dsum += (n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) + n[2] * (p[2] - c[2])) / l;
      dn++;
    }
  }
  info.normalDot = dn ? dsum / dn : NaN;
  info.centre = [0, 1, 2].map((k) => (info.min[k] + info.max[k]) / 2);
  for (let k = 0; k < 3; k++) { sceneMin[k] = Math.min(sceneMin[k], info.min[k]); sceneMax[k] = Math.max(sceneMax[k], info.max[k]); }
  totalTris += info.tris;
  if (nodes.has(info.name)) fail(`duplicate node name ${info.name}`);
  nodes.set(info.name, info);
}

// ---- budget + naming -------------------------------------------------------
check(bytes <= MAX_BYTES, `file size ${(bytes / 1048576).toFixed(2)} MiB <= 80 MiB`);
check(totalTris <= MAX_TRIS, `triangles ${totalTris.toLocaleString('en')} <= 3,000,000`);
check(nonMeshNodes.length === 0, `no non-mesh nodes (found ${nonMeshNodes.length})`);
check(root.listCameras().length === 0 && root.listAnimations().length === 0 && root.listTextures().length === 0,
  'no cameras, animations or textures');
const names = [...nodes.keys()];
const badPrefix = names.filter((n) => !n.startsWith('m:') && !n.startsWith('b:'));
check(badPrefix.length === 0, `every mesh node name starts with m: or b: (bad: ${badPrefix.slice(0, 5).join(' | ')})`);
const mNames = names.filter((n) => n.startsWith('m:'));
const bNames = names.filter((n) => n.startsWith('b:'));
check(mNames.length === 509, `m: nodes = ${mNames.length} (expected 509)`);
check(bNames.length === 277, `b: nodes = ${bNames.length} (expected 277)`);
const badExtras = names.filter((n) => nodes.get(n).extras?.src !== n);
check(badExtras.length === 0, `extras.src equals node name on every node (bad: ${badExtras.length})`);
const meshNameMismatch = root.listNodes().filter((n) => n.getMesh() && n.getMesh().getName() !== n.getName());
check(meshNameMismatch.length === 0, `mesh name equals node name (mismatches: ${meshNameMismatch.length})`);

check(nodes.has('m:Iliocostalis colli muscle.l') && !nodes.has('m:Iliocostalis colli muscle'),
  'Iliocostalis colli muscle exported as .l');
const sided = mNames.filter((n) => /\.[lr]$/.test(n));
const midline = mNames.filter((n) => !/\.[lr]$/.test(n));
const unpairedL = sided.filter((n) => n.endsWith('.l') && !nodes.has(n.slice(0, -2) + '.r'));
const unpairedR = sided.filter((n) => n.endsWith('.r') && !nodes.has(n.slice(0, -2) + '.l'));
check(unpairedL.length === 0 && unpairedR.length === 0,
  `every m: .l has a .r and vice versa (${sided.length} sided, ${midline.length} midline; unpaired: ${[...unpairedL, ...unpairedR].join(' | ')})`);
const midlineOff = midline.filter((n) => !(nodes.get(n).min[0] < 0 && nodes.get(n).max[0] > 0));
check(midlineOff.length === 0, `every midline m: node straddles X=0 (off: ${midlineOff.join(' | ')})`);
const wrongSide = sided.filter((n) => (n.endsWith('.l') ? nodes.get(n).centre[0] <= 0 : nodes.get(n).centre[0] >= 0));
check(wrongSide.length === 0, `every m: .l centre has X>0 and .r X<0 (wrong: ${wrongSide.join(' | ')})`);

// ---- transforms + materials -----------------------------------------------
const negDet = names.filter((n) => !(nodes.get(n).det > 0));
check(negDet.length === 0, `no non-positive-determinant node matrices (found ${negDet.length})`);
const matNames = root.listMaterials().map((m) => m.getName()).sort();
check(JSON.stringify(matNames) === JSON.stringify(['bone', 'muscle', 'tendon']), `materials exactly {bone, muscle, tendon}: ${matNames.join(', ')}`);
const badMat = names.filter((n) => [...nodes.get(n).materials].some((mt) => (n.startsWith('b:') ? mt !== 'bone' : !['muscle', 'tendon'].includes(mt))));
check(badMat.length === 0, `m: nodes use only muscle/tendon, b: nodes only bone (bad: ${badMat.length})`);

// ---- overall frame ---------------------------------------------------------
const height = sceneMax[1] - sceneMin[1];
const cX = (sceneMin[0] + sceneMax[0]) / 2;
console.log(`      scene bbox ${fmt(sceneMin)} .. ${fmt(sceneMax)}`);
check(Math.abs(height - 1.70) < 0.03, `height on Y ${height.toFixed(4)} m ~= 1.70`);
check(Math.abs(sceneMin[1]) < 0.001, `min Y ${sceneMin[1].toFixed(5)} ~= 0`);
check(Math.abs(cX) < 0.005, `bbox centre X ${cX.toFixed(5)} ~= 0`);
check(sceneMax[0] - sceneMin[0] < 0.8 && sceneMax[2] - sceneMin[2] < 0.4, 'X width < 0.8 m and Z depth < 0.4 m (Y is the long axis)');
// Facing +Z: sternum (front of chest) must be in front of the sacrum.
const sternum = nodes.get('b:Body of sternum') ?? nodes.get('b:Sternum');
const sacrum = nodes.get('b:Sacrum');
if (sternum && sacrum) check(sternum.centre[2] > sacrum.centre[2], `body faces +Z (sternum z ${sternum.centre[2].toFixed(3)} > sacrum z ${sacrum.centre[2].toFixed(3)})`);
else fail('cannot find sternum/sacrum for facing check');

// ---- named muscles: side, normals, source bbox --------------------------
let inventory = null, manifest = null;
if (fs.existsSync(inventoryPath)) inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
if (fs.existsSync(manifestPath)) manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const off = manifest?.offset_blender_frame;
const toGltf = (v) => [v[0] + off[0], v[2] + off[2], -(v[1] + off[1])];
const invByName = inventory ? new Map(inventory.objects.map((o) => [o.name, o])) : null;

for (const base of NAMED) {
  for (const side of ['l', 'r']) {
    const n = `m:${base}.${side}`;
    const info = nodes.get(n);
    if (!info) { fail(`${n} missing`); continue; }
    check(side === 'l' ? info.centre[0] > 0 : info.centre[0] < 0, `${n} centre X ${info.centre[0].toFixed(4)} on ${side === 'l' ? '+X' : '-X'}`);
    check(info.volume > 0 && info.normalDot > 0,
      `${n} outward winding: signed volume ${(info.volume * 1e6).toFixed(2)} cm^3 > 0, mean dot(n, v-c) ${info.normalDot.toFixed(4)} > 0`);
    if (invByName && off) {
      const src = invByName.get(`${base}.${side}`);
      if (!src) { fail(`${base}.${side} not in inventory`); continue; }
      const a = toGltf(src.world_bbox_min), b = toGltf(src.world_bbox_max);
      const exp = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
      const err = Math.max(...[0, 1, 2].map((k) => Math.abs(exp[k] - info.centre[k])));
      check(err <= TOL, `${n} bbox centre matches source matrix_world bbox (max err ${(err * 1000).toFixed(3)} mm)`);
    } else if (noSource) console.log(`SKIP  ${n} source bbox (inventory/manifest missing)`);
    else fail(`${n} source bbox: ${inventoryPath} or ${manifestPath} missing (use --no-source to skip)`);
  }
}

// ---- every node vs export manifest (pre-compression geometry) --------------
if (manifest) {
  let worst = 0, worstName = '', missing = 0, triMismatch = 0;
  for (const o of manifest.objects) {
    const info = nodes.get(o.name);
    if (!info) { missing++; continue; }
    // weld removes triangles with coincident corners; nothing else may change
    if (info.tris > o.tris || info.tris < o.tris - (o.tris_degenerate ?? 0)) triMismatch++;
    for (let k = 0; k < 3; k++) {
      const e = Math.max(Math.abs(info.min[k] - o.bbox_min[k]), Math.abs(info.max[k] - o.bbox_max[k]));
      if (e > worst) { worst = e; worstName = o.name; }
    }
  }
  check(missing === 0 && manifest.objects.length === nodes.size, `manifest objects all present (${manifest.objects.length} vs ${nodes.size} nodes)`);
  check(triMismatch === 0, `per-node triangle counts equal the export manifest minus degenerate triangles (mismatches: ${triMismatch})`);
  check(worst <= TOL, `every node bbox within 2 mm of export manifest (worst ${(worst * 1000).toFixed(4)} mm, ${worstName})`);
} else if (noSource) console.log('SKIP  manifest comparison');
else fail(`${manifestPath} missing (use --no-source to skip)`);

// ---- informational: winding across the whole file -------------------------
const negVol = names.filter((n) => nodes.get(n).volume <= 0);
console.log(`INFO  nodes with signed volume <= 0 (open/sheet-like meshes): ${negVol.length} ${negVol.join(' | ')}`);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
