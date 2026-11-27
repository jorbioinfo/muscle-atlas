// Names audit: do positional names in the catalog match where the meshes actually are?
//
// Usage: node tools/audit-names.mjs   (npm run audit:names)
//
// Each expectation orders named structures along an axis, measured on the glb on both sides:
//   y    = height (glTF +Y up)                 z    = anteriority (body faces +Z)
//   lat  = |x|, distance from the midline     size = surface area   len = largest bbox extent
// Positions are area-weighted centroids of the meshes.
// A name is a part's nameEn or a whole muscle's nameEn. If a part shares its name with a whole
// muscle (extensor digitorum longus: the belly part and the whole muscle with its tendon), the
// bare name is ambiguous and throws; write 'part:<name>' or 'whole:<name>'.
// Every expectation is checked twice:
//   catalog: the name is the catalog's (whole-muscle nameEn, or a part's nameEn), with the
//            catalog's meshes. A mismatch here is a FAIL (exit 1).
//   source:  the name is the glb object name. A mismatch here alone is a source mislabel that the
//            catalog has already corrected; it is reported as SOURCE but does not fail.
// Left/right: every m: node's centroid must have x > 0 for .l and x < 0 for .r (also asserted by
// tools/check-glb.mjs; repeated here so this audit stands alone).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

// [axis, [names, from greatest to least], note]
const EXPECT = [
  // ---- (a) parts of multi-part muscles
  ['y', ['Descending part of trapezius muscle', 'Transverse part of trapezius muscle', 'Ascending part of trapezius muscle'], 'upper -> middle -> lower trapezius'],
  ['z', ['Clavicular part of deltoid muscle', 'Acromial part of deltoid muscle', 'Scapular spinal part of deltoid muscle'], 'anterior -> lateral -> posterior deltoid'],
  ['y', ['Clavicular head of pectoralis major muscle', 'Sternocostal head of pectoralis major muscle', '(Abdominal part of pectoralis major muscle)'], 'clavicular highest, abdominal lowest'],
  ['lat', ['Long head of biceps brachii', 'Short head of biceps brachii'], 'short head medial (coracoid)'],
  ['lat', ['Lateral head of triceps brachii', 'Long head of triceps brachii'], 'lateral head lateral'],
  ['lat', ['Lateral head of triceps brachii', 'Medial head of triceps brachii'], 'medial head medial'],
  ['y', ['Long head of triceps brachii', 'Medial head of triceps brachii'], 'long head reaches the scapula; medial head is distal'],
  ['lat', ['Radial head of flexor digitorum superficialis', 'Humero-ulnar head of flexor digitorum superficialis'], 'radial head on the radial (lateral) side'],
  ['z', ['Humeral head of flexor carpi ulnaris', 'Ulnar head of flexor carpi ulnaris'], 'ulnar head from the olecranon / posterior ulna'],
  ['y', ['Humeral head of extensor carpi ulnaris', 'Ulnar head of extensor carpi ulnaris'], 'humeral head from the lateral epicondyle, ulnar head from the ulna below'],
  ['z', ['Superficial head of pronator teres', 'Deep head of pronator teres'], 'superficial (humeral) head anterior'],
  ['z', ['Superficial head of flexor pollicis brevis', 'Deep head of flexor pollicis brevis'], 'superficial head palmar'],
  ['y', ['Oblique head of adductor pollicis', 'Transverse head of adductor pollicis'], 'oblique head proximal (carpus)'],
  ['z', ['Transverse head of adductor hallucis', 'Oblique head of adductor hallucis'], 'transverse head distal (at the toes, foot points +Z)'],
  ['lat', ['Lateral head of flexor hallucis brevis', 'Medial head of flexor hallucis brevis'], 'lateral head lateral'],
  ['lat', ['Lateral head of gastrocnemius', 'Medial head of gastrocnemius'], 'lateral head lateral'],
  ['y', ['Long head of biceps femoris', 'Short head of biceps femoris'], 'long head from the ischial tuberosity'],
  ['lat', ['Superficial part of masseter', 'Deep part of masseter'], 'superficial part lateral'],
  ['z', ['Anterior belly of digastric muscle', 'Intermediate tendon of digastric muscle', 'Posterior belly of digastric muscle'], 'anterior -> tendon -> posterior'],
  ['y', ['Superior head of lateral pterygoid muscle', 'Inferior head of lateral pterygoid muscle'], 'superior head above'],
  ['size', ['Orbital part of orbicularis oculi', 'Palpebral part of orbicularis oculi'], 'concentric rings: orbital part is the larger outer ring (no single axis)'],
  ['lat', ['Oblique part of cricothyroid muscle', 'Straight part of cricothyroid muscle'], 'oblique part runs posterolaterally to the inferior horn; straight part is medial (front-to-back differs by only 2 mm, left out)'],
  ['y', ['Thyro-epiglottic part of thyro-arytenoid muscle', 'External part of thyro-arytenoid muscle'], 'thyro-epiglottic part reaches up to the epiglottis'],
  ['z', ['Ventral parts of lateral intertransversarii lumborum muscles', 'Dorsal parts of lateral intertransversarii lumborum muscles'], 'ventral anterior'],
  ['y', ['part:Extensor digitorum longus', 'Tendon of extensor digitorum longus'], 'tendon continues below the belly onto the foot'],
  // Not encoded: the single ary-epiglottic part of the oblique arytenoid (no sibling).

  // ---- (b) whole-muscle families with opposing positional words
  ['y', ['Superior rectus muscle', 'Inferior rectus muscle'], ''],
  ['y', ['Superior oblique muscle', 'Inferior oblique muscle'], ''],
  ['y', ['Superior tarsus', 'Inferior tarsus'], ''],
  ['y', ['Superior gemellus muscle', 'Inferior gemellus muscle'], ''],
  ['y', ['Superior pharyngeal constrictor', 'Middle pharyngeal constrictor', 'Inferior pharyngeal constrictor'], ''],
  ['y', ['Serratus posterior superior muscle', 'Serratus posterior inferior muscle'], ''],
  ['y', ['Obliquus superior capitis muscle', 'Obliquus inferior capitis muscle'], ''],
  ['y', ['Superior extensor retinaculum of ankle', 'Inferior extensor retinaculum of ankle'], ''],
  ['y', ['Superior fibular retinaculum', 'Inferior fibular retinaculum'], ''],
  ['y', ['Levator labii superioris', 'Depressor labii inferioris'], 'upper vs lower lip'],
  ['y', ['Levator anguli oris', 'Depressor anguli oris'], 'above vs below the mouth corner'],
  ['y', ['Splenius capitis muscle', 'Splenius colli muscle'], 'regional series: capitis > colli > thoracis > lumborum'],
  ['y', ['Longus capitis muscle', 'Longus colli muscle'], ''],
  ['y', ['Spinalis capitis muscle', 'Spinalis colli muscle', 'Spinalis thoracis muscle'], ''],
  ['y', ['Longissimus capitis muscle', 'Longissimus colli muscle', 'Longissimus thoracis muscle'], ''],
  ['y', ['Iliocostalis colli muscle', 'Iliocostalis thoracis muscle', 'Iliocostalis lumborum muscle'], ''],
  ['y', ['Semispinalis colli muscle', 'Semispinalis thoracis muscle'], ''],
  ['y', ['Multifidus colli muscle', 'Multifidus thoracis muscle', 'Multifidus lumborum muscle'], ''],
  ['y', ['Interspinales colli muscles', 'Interspinales thoracis muscles', 'Interspinales lumborum muscles'], ''],
  ['z', ['Scalenus anterior muscle', 'Scalenus medius muscle', 'Scalenus posterior muscle'], ''],
  ['z', ['Tibialis anterior muscle', 'Tibialis posterior muscle'], ''],
  ['z', ['Serratus anterior muscle', 'Serratus posterior superior muscle'], ''],
  ['z', ['Rectus anterior capitis muscle', 'Rectus posterior major capitis muscle'], ''],
  ['z', ['Lateral crico-arytenoid muscle', 'Posterior crico-arytenoid muscle'], ''],
  ['z', ['Palmar interossei muscles', 'Dorsal interossei muscles of hand'], 'palm faces +Z'],
  ['y', ['Dorsal interossei muscles of foot', 'Plantar interossei muscles'], 'dorsum above the sole'],
  ['lat', ['Lateral rectus muscle', 'Medial rectus muscle'], ''],
  ['lat', ['Lateral pterygoid muscle', 'Medial pterygoid muscle'], ''],
  ['lat', ['Lateral patellar retinaculum', 'Medial patellar retinaculum'], ''],
  ['lat', ['Vastus lateralis muscle', 'Vastus medialis muscle'], 'vastus intermedius left out: it lies between them front-to-back, not side-to-side'],
  ['lat', ['Rectus lateralis capitis muscle', 'Rectus anterior capitis muscle'], ''],
  ['size', ['Pectoralis major muscle', 'Pectoralis minor muscle'], ''],
  ['size', ['Rhomboid major muscle', 'Rhomboid minor muscle'], ''],
  ['y', ['Teres minor muscle', 'Teres major muscle'], 'teres minor above (greater tubercle), teres major below (inferior angle). Size is not used: in this model teres minor has the larger surface (93 vs 69 cm2), but the source material slots agree with the labels (minor: External rotation, major: Internal rotator)'],
  ['size', ['Gluteus maximus muscle', 'Gluteus medius muscle', 'Gluteus minimus muscle'], ''],
  ['size', ['Zygomaticus major muscle', 'Zygomaticus minor muscle'], ''],
  ['size', ['Rectus posterior major capitis muscle', 'Rectus posterior minor capitis muscle'], ''],
  ['size', ['Adductor magnus', 'Adductor longus'], ''],
  ['size', ['Adductor magnus', 'Adductor brevis'], ''],
  ['len', ['Adductor longus', 'Adductor brevis'], ''],
  ['len', ['Extensor carpi radialis longus', 'Extensor carpi radialis brevis'], ''],
  ['len', ['Extensor pollicis longus', 'Extensor pollicis brevis'], ''],
  ['len', ['Abductor pollicis longus', 'Abductor pollicis brevis'], ''],
  ['len', ['Flexor pollicis longus', 'Flexor pollicis brevis'], ''],
  ['len', ['Fibularis longus muscle', 'Fibularis brevis muscle'], ''],
  ['len', ['whole:Extensor digitorum longus', 'Extensor digitorum brevis'], 'whole muscle (belly + tendon), not the belly part of the same name'],
  ['len', ['Extensor hallucis longus', 'Extensor hallucis brevis'], ''],
  ['len', ['Flexor digitorum longus', 'Flexor digitorum brevis'], ''],
  ['len', ['Flexor hallucis longus', 'Flexor hallucis brevis'], ''],
  // radial vs ulnar: in the anatomical position (palm forward) the radial (thumb) side is lateral
  ['lat', ['Flexor carpi radialis', 'Flexor carpi ulnaris'], 'radial side lateral'],
  ['lat', ['Extensor carpi radialis longus', 'Extensor carpi ulnaris'], 'radial side lateral'],
  // pollicis / hallucis vs digiti minimi: thumb lateral in the hand, great toe medial in the foot
  ['lat', ['Abductor pollicis brevis', 'Abductor digiti minimi of hand'], 'thumb side lateral'],
  ['lat', ['Flexor pollicis brevis', 'Flexor digiti minimi of hand'], 'thumb side lateral'],
  ['lat', ['Opponens pollicis muscle', 'Opponens digiti minimi muscle of hand'], 'thumb side lateral'],
  ['lat', ['Abductor digiti minimi of foot', 'Abductor hallucis'], 'great toe medial'],
  ['lat', ['Flexor digiti minimi of foot', 'Flexor hallucis brevis'], 'great toe medial'],
  // minimus is the upper part of adductor magnus
  ['y', ['(Adductor minimus)', 'Adductor magnus'], 'adductor minimus is the uppermost part of the adductor mass'],
  // fibularis tertius belongs to the anterior compartment, longus and brevis to the lateral one
  ['z', ['Fibularis tertius muscle', 'Fibularis longus muscle'], 'anterior compartment in front of the lateral compartment'],
  ['z', ['Fibularis tertius muscle', 'Fibularis brevis muscle'], 'anterior compartment in front of the lateral compartment'],
  // wrist retinacula: flexor on the palmar side (palm faces +Z), extensor on the dorsal side
  ['z', ['Flexor retinaculum of wrist', 'Extensor retinaculum of wrist'], 'palm faces +Z'],
  // Left out as ambiguous for a centroid/size test:
  //  - external / internal / innermost intercostals, external / internal abdominal oblique:
  //    concentric sheets, no single axis separates them.
  //  - obturator internus / externus: "internus" is about the pelvis, not an axis.
  //  - flexor digitorum superficialis / profundus: both run from the forearm into the fingers,
  //    so the centroid's front-to-back position follows the tendons and the forearm's angle
  //    (FDS centroid is 3 mm behind FDP's). Superficial-over-deep is asserted instead by
  //    tools/audit-cover.mjs (FDS covers 74% of FDP from the front; self-test "FDS under FDP").
  //  - levatores longi / breves costarum: each node is a whole series, so the bbox spans the
  //    thorax for both and length says nothing about one slip.
];

const AXES = {
  y: (s) => s.c[1],
  z: (s) => s.c[2],
  lat: (s) => Math.abs(s.c[0]),
  size: (s) => s.area,
  len: (s) => Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]),
};

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('public/models/body.glb');
const muscles = JSON.parse(fs.readFileSync('data/muscles.json', 'utf8'));

/** Geometry stats per m: node: area-weighted centroid, area, bbox. */
const node = new Map();
const e = [0, 0, 0];
for (const n of doc.getRoot().listNodes()) {
  const src = n.getExtras().src;
  if (!src?.startsWith('m:') || !n.getMesh()) continue;
  const m = n.getWorldMatrix();
  const s = { cw: [0, 0, 0], area: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const prim of n.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const P = [];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, e);
      const w = [0, 1, 2].map((r) => m[r] * e[0] + m[4 + r] * e[1] + m[8 + r] * e[2] + m[12 + r]);
      P.push(w);
      for (let k = 0; k < 3; k++) { s.min[k] = Math.min(s.min[k], w[k]); s.max[k] = Math.max(s.max[k], w[k]); }
    }
    const idx = prim.getIndices();
    const count = idx ? idx.getCount() : pos.getCount();
    for (let j = 0; j + 2 < count; j += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => P[idx ? idx.getScalar(j + q) : j + q]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const ar = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      s.area += ar;
      for (let k = 0; k < 3; k++) s.cw[k] += ar * (a[k] + b[k] + c[k]) / 3;
    }
  }
  s.c = s.cw.map((x) => x / s.area);
  node.set(src, s);
}

function merge(names) {
  const list = names.map((n) => node.get(n)).filter(Boolean);
  if (!list.length) return undefined;
  const area = list.reduce((t, s) => t + s.area, 0);
  return {
    area,
    c: [0, 1, 2].map((k) => list.reduce((t, s) => t + s.c[k] * s.area, 0) / area),
    min: [0, 1, 2].map((k) => Math.min(...list.map((s) => s.min[k]))),
    max: [0, 1, 2].map((k) => Math.max(...list.map((s) => s.max[k]))),
  };
}

// catalog lookups. A name is a part's nameEn or a whole muscle's nameEn. When a part has the
// same name as a whole muscle (the belly part of extensor digitorum longus), an unprefixed name
// is ambiguous and throws: write 'part:<name>' or 'whole:<name>'.
const partsByName = new Map();
for (const m of muscles) for (const p of m.parts ?? []) partsByName.set(p.nameEn.toLowerCase(), p.meshes);
const wholeByName = new Map(muscles.map((m) => [m.nameEn.toLowerCase(), m.meshes]));
const parseName = (name) => {
  const [, kind, base] = /^(?:(part|whole):)?(.*)$/.exec(name);
  const key = base.toLowerCase();
  if (!kind && partsByName.has(key) && wholeByName.has(key)) throw new Error(`expectation name '${name}' is both a part and a whole muscle: prefix it with part: or whole:`);
  return { kind: kind ?? (partsByName.has(key) ? 'part' : 'whole'), base, key };
};
const catalogMeshes = (name, side) => {
  const { kind, key } = parseName(name);
  const meshes = (kind === 'part' ? partsByName : wholeByName).get(key);
  if (!meshes) throw new Error(`expectation names unknown catalog ${kind} '${name}'`);
  return meshes[side] ?? meshes.M ?? [];
};
const sourceMeshes = (name, side) => {
  const { kind, key } = parseName(name);
  // a whole muscle made of several source objects has no source object of its own
  if (kind === 'whole' && partsByName.has(key)) return catalogMeshes(name, side);
  const sfx = side === 'L' ? '.l' : '.r';
  const hits = [...node.keys()].filter((k) => k.toLowerCase() === `m:${key}${sfx}` || k.toLowerCase() === `m:${key}`);
  // a merged muscle has no source object of its own: its source meshes are the catalog's
  return hits.length ? hits : catalogMeshes(name, side);
};

let fails = 0, sourceOnly = 0, checks = 0;
const fmtv = (axis, v) => (axis === 'size' ? `${(v * 1e4).toFixed(1)} cm2` : `${(v * 100).toFixed(1)} cm`);
for (const [axis, names, note] of EXPECT) {
  for (const side of ['L', 'R']) {
    const evalWith = (resolve) => names.map((n) => AXES[axis](merge(resolve(n, side))));
    const cat = evalWith(catalogMeshes);
    const src = evalWith(sourceMeshes);
    const ok = (vals) => vals.every((v, i) => i === 0 || vals[i - 1] > v);
    checks++;
    const show = (vals) => names.map((n, i) => `${n}=${fmtv(axis, vals[i])}`).join(' > ');
    if (!ok(cat)) { fails++; console.log(`FAIL   [${axis}] ${side} catalog: expected ${show(cat)}${note ? ` (${note})` : ''}`); }
    else if (!ok(src)) { sourceOnly++; console.log(`SOURCE [${axis}] ${side} glb object names are wrong, catalog corrects them: ${show(src)}`); }
  }
}

// left/right
let lr = 0;
for (const [src, s] of node) {
  if (src.endsWith('.l') && !(s.c[0] > 0)) { lr++; console.log(`FAIL   ${src}: centroid x ${s.c[0].toFixed(3)} should be > 0`); }
  if (src.endsWith('.r') && !(s.c[0] < 0)) { lr++; console.log(`FAIL   ${src}: centroid x ${s.c[0].toFixed(3)} should be < 0`); }
}
console.log(`expectations ${EXPECT.length} x 2 sides = ${checks} checks; catalog failures ${fails}; source-only mislabels ${sourceOnly}; left/right failures ${lr} (of ${node.size} m: nodes)`);
process.exit(fails || lr ? 1 : 0);
