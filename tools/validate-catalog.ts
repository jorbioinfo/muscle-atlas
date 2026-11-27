// Validates data/muscles.json + data/groups.json against public/models/body.glb
// (and assets-src/download/TA2.csv when present).
//
// Usage: npx tsx tools/validate-catalog.ts   (or: npm run validate)
// Exits 1 on any violation.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { buildCatalog } from '../src/data/catalog.ts';
import { SIDES } from '../src/data/keys.ts';
import type { Group, Muscle, Region, Side } from '../src/data/types.ts';

const GLB = 'public/models/body.glb';
const TA2 = 'assets-src/download/TA2.csv';
const REGIONS: Region[] = [
  'head', 'neck', 'chest-abdomen', 'back', 'shoulder', 'upper-arm', 'forearm', 'hand', 'hip', 'thigh', 'leg', 'foot',
];
const CLIMBING = [
  'flexor-digitorum-profundus', 'flexor-digitorum-superficialis', 'brachialis', 'brachioradialis',
  'latissimus-dorsi', 'supraspinatus', 'infraspinatus', 'teres-minor', 'subscapularis',
  'serratus-anterior', 'rhomboid-major', 'rhomboid-minor', 'trapezius',
];
// asset-findings §4: the 24 non-belly names in the source Muscles collection.
const CONNECTIVE_NAMES = [
  'Calcaneal tendon', 'Common tendinous ring', 'Epicranial aponeurosis', 'Extensor retinaculum of wrist',
  'Flexor retinaculum of ankle', 'Flexor retinaculum of wrist', 'Iliotibial tract', 'Inferior extensor retinaculum of ankle',
  'Inferior fibular retinaculum', 'Inferior tarsus', 'Inguinal ligament', 'Intermediate tendon of digastric muscle',
  'Lateral patellar retinaculum', 'Linea alba', 'Medial patellar retinaculum', 'Plantar aponeurosis',
  'Superficial transverse metacarpal ligament', 'Superficial transverse metatarsal ligament',
  'Superior extensor retinaculum of ankle', 'Superior fibular retinaculum', 'Superior tarsus',
  'Tendinous arch of levator ani', 'Tendon of extensor digitorum longus', 'Trochlea of superior oblique muscle',
];
// Whole muscles that genuinely have no TA2 row (none at present).
const NO_TA2_ALLOWED = new Set<string>([]);
const MIN_LAYERS = 1;
const MAX_LAYERS = 7;

const errors: string[] = [];
const err = (msg: string) => errors.push(msg);

const muscles = JSON.parse(fs.readFileSync('data/muscles.json', 'utf8')) as Muscle[];
const groups = JSON.parse(fs.readFileSync('data/groups.json', 'utf8')) as Group[];

// ---- glb node names (from extras.src) ---------------------------------------
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(GLB);
const glbMuscleNodes = new Set<string>();
let nameMismatches = 0;
for (const node of doc.getRoot().listNodes()) {
  const src = (node.getExtras() as { src?: unknown }).src;
  if (typeof src !== 'string') {
    err(`glb node '${node.getName()}' has no extras.src`);
    continue;
  }
  if (node.getName() !== src) {
    nameMismatches++;
    err(`glb node name '${node.getName()}' differs from extras.src '${src}'`);
  }
  if (src.startsWith('m:')) glbMuscleNodes.add(src);
}

// ---- id rule ----------------------------------------------------------------
function idFor(nameEn: string): string {
  return nameEn
    .toLowerCase()
    .replace(/ muscle$/, '')
    .replace(/[()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const sideOfName = (node: string): Side => (node.endsWith('.l') ? 'L' : node.endsWith('.r') ? 'R' : 'M');

// ---- per-muscle checks ------------------------------------------------------
const groupIds = new Set(groups.map((g) => g.id));
const owner = new Map<string, string>();
const ids = new Set<string>();

for (const m of muscles) {
  const tag = m.id ?? '(no id)';
  if (ids.has(m.id)) err(`${tag}: duplicate id`);
  ids.add(m.id);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.id)) err(`${tag}: id is not a slug`);
  if (m.id !== idFor(m.nameEn)) err(`${tag}: id should be '${idFor(m.nameEn)}' for nameEn '${m.nameEn}'`);
  if (m.kind !== 'muscle' && m.kind !== 'connective') err(`${tag}: kind missing or invalid (${String(m.kind)})`);
  if (!REGIONS.includes(m.region)) err(`${tag}: bad region ${String(m.region)}`);
  if (!Number.isInteger(m.layer) || m.layer < 1) err(`${tag}: bad layer ${String(m.layer)}`);
  if (!groupIds.has(m.group)) err(`${tag}: unknown group '${m.group}'`);
  if (m.nameZh !== null && (typeof m.nameZh !== 'string' || m.nameZh.trim() === '')) err(`${tag}: nameZh must be null or non-empty`);
  if (m.standardId === undefined) {
    if (!NO_TA2_ALLOWED.has(m.id)) err(`${tag}: standardId missing (add to NO_TA2_ALLOWED only if TA2 has no row)`);
  } else if (!/^TA2:\d+$/.test(m.standardId)) err(`${tag}: bad standardId ${m.standardId}`);

  for (const key of Object.keys(m.meshes)) if (!SIDES.includes(key as Side)) err(`${tag}: bad side key ${key}`);
  if (m.meshes.L && !m.meshes.R) err(`${tag}: has L but no R`);
  if (m.meshes.R && !m.meshes.L) err(`${tag}: has R but no L`);
  let count = 0;
  for (const side of SIDES) {
    if (m.meshes[side]?.length === 0) err(`${tag}: empty mesh array for ${side}`);
    for (const node of m.meshes[side] ?? []) {
      count++;
      if (!glbMuscleNodes.has(node)) err(`${tag}: mesh '${node}' not in glb`);
      if (sideOfName(node) !== side) err(`${tag}: mesh '${node}' listed under ${side} but its suffix says ${sideOfName(node)}`);
      const prev = owner.get(node);
      if (prev) err(`${tag}: mesh '${node}' already belongs to ${prev}`);
      owner.set(node, m.id);
    }
  }
  if (count === 0) err(`${tag}: no meshes`);

  const partOwner = new Map<string, string>();
  for (const part of m.parts ?? []) {
    if (!SIDES.some((s) => (part.meshes[s] ?? []).length > 0)) err(`${tag}: part '${part.nameEn}' has no meshes`);
    for (const side of SIDES) {
      if (part.meshes[side]?.length === 0) err(`${tag}: part '${part.nameEn}' has empty mesh array for ${side}`);
      for (const node of part.meshes[side] ?? []) {
        const prevPart = partOwner.get(node);
        if (prevPart) err(`${tag}: mesh '${node}' is in parts '${prevPart}' and '${part.nameEn}'`);
        partOwner.set(node, part.nameEn);
        if (!(m.meshes[side] ?? []).includes(node)) err(`${tag}: part '${part.nameEn}' mesh '${node}' (${side}) not in muscle meshes`);
      }
    }
  }
}

for (const node of glbMuscleNodes) if (!owner.has(node)) err(`glb node '${node}' belongs to no muscle`);

// ---- the 24 connective source names: a connective entry's mesh, or a part of a muscle
const baseOf = (node: string) => node.slice(2).replace(/\.[lr]$/, '');
for (const name of CONNECTIVE_NAMES) {
  const nodes = [...glbMuscleNodes].filter((n) => baseOf(n) === name);
  if (nodes.length === 0) err(`connective '${name}': no glb nodes`);
  for (const node of nodes) {
    const m = muscles.find((x) => x.id === owner.get(node));
    if (!m) continue;
    const asPart = (m.parts ?? []).some((p) => SIDES.some((s) => (p.meshes[s] ?? []).includes(node)));
    if (m.kind !== 'connective' && !asPart) err(`connective '${name}': ${node} is in muscle ${m.id} but not as a part`);
  }
}

// ---- groups -----------------------------------------------------------------
const seenGroups = new Set<string>();
for (const g of groups) {
  if (seenGroups.has(g.id)) err(`group ${g.id}: duplicate`);
  seenGroups.add(g.id);
  if (!muscles.some((m) => m.group === g.id)) err(`group ${g.id}: has no muscles`);
  if (!g.nameZh || !g.actions) err(`group ${g.id}: nameZh/actions missing`);
  if (g.release !== null && (!g.release.stretch || !g.release.pressure)) err(`group ${g.id}: release incomplete`);
}

// ---- layers: consecutive from 1 per region ----------------------------------
const layersByRegion = new Map<Region, number[]>();
for (const region of REGIONS) {
  const layers = [...new Set(muscles.filter((m) => m.region === region).map((m) => m.layer))].sort((a, b) => a - b);
  layersByRegion.set(region, layers);
  if (layers.length === 0) {
    err(`region ${region}: no entries`);
    continue;
  }
  if (layers.some((l, i) => l !== i + 1)) err(`region ${region}: layers not consecutive from 1: ${layers.join(',')}`);
  if (layers.length < MIN_LAYERS || layers.length > MAX_LAYERS) err(`region ${region}: ${layers.length} layers, want ${MIN_LAYERS}-${MAX_LAYERS}`);
}

// ---- individual release: both halves present (a card must never show an empty 伸展 / 按壓) ----
for (const m of muscles) {
  if (m.release === undefined) continue;
  if (typeof m.release?.stretch !== 'string' || !m.release.stretch.trim()) err(`${m.id}: release.stretch is empty`);
  if (typeof m.release?.pressure !== 'string' || !m.release.pressure.trim()) err(`${m.id}: release.pressure is empty`);
  if (m.release.caution !== undefined && (typeof m.release.caution !== 'string' || !m.release.caution.trim())) {
    err(`${m.id}: release.caution must be omitted or non-empty`);
  }
}

// ---- names within a group must differ (search rows and the highlight list tell entries apart by group) ----
const nameInGroup = new Map<string, string>();
for (const m of muscles) {
  if (!m.nameZh) continue;
  const key = `${m.group}\u0000${m.nameZh}`;
  if (nameInGroup.has(key)) err(`${m.id}: nameZh '${m.nameZh}' is also ${nameInGroup.get(key)} in group ${m.group}`);
  nameInGroup.set(key, m.id);
}

// ---- aliases: search-only colloquial terms, never shown ---------------------------------------
const labelOwner = new Map<string, string>(); // every name already on screen somewhere → entry id
for (const m of muscles) {
  for (const n of [m.nameZh, m.nameEn, ...(m.parts ?? []).flatMap((p) => [p.nameZh, p.nameEn])]) {
    if (n) labelOwner.set(n.toLowerCase(), m.id);
  }
}
const aliasOwner = new Map<string, string>();
for (const m of muscles) {
  if (m.aliases === undefined) continue;
  if (!Array.isArray(m.aliases) || !m.aliases.length) {
    err(`${m.id}: aliases must be a non-empty array when present`);
    continue;
  }
  for (const a of m.aliases) {
    if (typeof a !== 'string' || !a.trim() || a !== a.trim()) {
      err(`${m.id}: alias ${JSON.stringify(a)} must be a non-empty trimmed string`);
      continue;
    }
    const key = a.toLowerCase();
    if (labelOwner.has(key)) err(`${m.id}: alias '${a}' duplicates the name of ${labelOwner.get(key)}`);
    if (aliasOwner.has(key)) err(`${m.id}: alias '${a}' is already an alias of ${aliasOwner.get(key)}`);
    aliasOwner.set(key, m.id);
  }
}

// ---- floor: a bone-adjacent muscle that never fades (measured by tools/audit-cover.mjs) ---
for (const m of muscles) {
  if (!('floor' in m)) continue;
  if (m.floor !== true) err(`${m.id}: floor must be true when present (omit it otherwise), got ${JSON.stringify(m.floor)}`);
  if (m.kind !== 'muscle') err(`${m.id}: floor on a ${m.kind} entry (muscles only)`);
  const deepest = Math.max(...(layersByRegion.get(m.region) ?? [m.layer]));
  if (m.layer === deepest) err(`${m.id}: floor in ${m.region}'s deepest layer ${deepest} has no effect (that layer never fades)`);
}

// ---- climbing muscles have individual release -------------------------------
for (const id of CLIMBING) {
  const m = muscles.find((x) => x.id === id);
  if (!m) err(`climbing muscle ${id}: missing`);
  else if (!m.release || !m.actions) err(`climbing muscle ${id}: needs individual actions and release`);
}

// ---- TA2 names --------------------------------------------------------------
if (fs.existsSync(TA2)) {
  const ta2 = new Map<string, string[]>();
  for (let line of fs.readFileSync(TA2, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    line = line.trim();
    if (line.startsWith('"') && line.endsWith('"')) line = line.slice(1, -1);
    const [tid, english] = line.split(';');
    if (!tid || !english) continue;
    ta2.set(english, [...(ta2.get(english) ?? []), tid]);
  }
  for (const m of muscles) {
    if (m.standardId === undefined) continue;
    const tids = ta2.get(m.nameEn);
    if (!tids) err(`${m.id}: nameEn '${m.nameEn}' not in TA2.csv English column`);
    else if (!tids.includes(m.standardId.slice(4))) err(`${m.id}: standardId ${m.standardId} but TA2 has ${tids.join('/')}`);
    for (const p of m.parts ?? []) if (!ta2.has(p.nameEn)) err(`${m.id}: part nameEn '${p.nameEn}' not in TA2.csv`);
  }
} else {
  console.log(`SKIP  TA2 name check: ${TA2} not found (assets-src is git-ignored)`);
}

// ---- the catalog builds ----------------------------------------------------
try {
  buildCatalog(muscles, groups);
} catch (e) {
  err(`buildCatalog threw: ${(e as Error).message}`);
}

// ---- summary ----------------------------------------------------------------
const connective = muscles.filter((m) => m.kind === 'connective').length;
const nullZh = muscles.filter((m) => m.nameZh === null).length;
const floor = muscles.filter((m) => m.floor).length;
console.log(`muscles: ${muscles.length} entries (${muscles.length - connective} muscle, ${connective} connective), ${groups.length} groups, ${floor} floor`);
console.log(`glb m: nodes: ${glbMuscleNodes.size}, assigned: ${owner.size}; node name vs extras.src mismatches: ${nameMismatches}`);
console.log(`nameZh null: ${nullZh}`);
for (const region of REGIONS) {
  const counts = (layersByRegion.get(region) ?? []).map((l) => `${l}:${muscles.filter((m) => m.region === region && m.layer === l).length}`);
  console.log(`layers ${region}: ${counts.join(' ')}`);
}

if (errors.length) {
  for (const e of errors) console.log(`FAIL  ${e}`);
  console.log(`${errors.length} violation(s)`);
  process.exit(1);
}
console.log('OK');
