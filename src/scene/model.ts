import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { makeKey } from '../data/keys.ts';
import type { Catalog, Muscle, Side } from '../data/types.ts';
import { installFx } from './look.ts';

/** Everything belonging to one muscle on one side (state key '<muscleId>:<Side>'). */
export interface MuscleEntry {
  key: string;
  muscle: Muscle;
  side: Side;
  meshes: THREE.Mesh[];
  /** Depth-only twins of `meshes` (children of them), drawn while the entry is fading. */
  proxies: THREE.Mesh[];
  depth: THREE.MeshBasicMaterial;
  /** Per-entry material clones: share the base materials' shader programs, differ only in uniforms. */
  belly: THREE.MeshStandardMaterial;
  tendon: THREE.MeshStandardMaterial;
  baseBelly: THREE.Color;
  baseTendon: THREE.Color;
}

export interface BodyModel {
  root: THREE.Object3D;
  meshesOf(muscleId: string, side: Side): THREE.Mesh[];
  entries: MuscleEntry[];
  /** Always-visible, never-pickable meshes: bones, plus any muscle node missing from the catalog. */
  occluders: THREE.Mesh[];
  /** The shared bone material (dimmed while a highlight is on). */
  bone: THREE.MeshStandardMaterial;
  /** Frees every geometry and material this model owns. */
  dispose(): void;
}

export const MUSCLE_COLOR = new THREE.Color(0x92382f);
export const TENDON_COLOR = new THREE.Color(0xe4dccd);
export const BONE_COLOR = new THREE.Color(0x8f8a80);

/**
 * Which look a mesh gets. Muscles keep the glb's slot (belly or tendon primitive); connective
 * entries (retinacula, aponeuroses, tracts, ligaments) are drawn entirely with the tendon look,
 * because the glb puts many of them on the muscle slot.
 */
export function materialRole(kind: Muscle['kind'], loadedMaterialName: string): 'belly' | 'tendon' {
  if (kind === 'connective') return 'tendon';
  return loadedMaterialName === 'tendon' ? 'tendon' : 'belly';
}

/** Both blend states use the same shader: three only defines OPAQUE with NormalBlending. */
export function setFade(mat: THREE.Material, fading: boolean) {
  mat.transparent = fading;
  mat.depthWrite = !fading;
  mat.blending = fading ? THREE.CustomBlending : THREE.NoBlending;
}

function fadeMaterial(mat: THREE.MeshStandardMaterial) {
  setFade(mat, false);
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.OneFactor;
  mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return installFx(mat);
}

function baseMaterials() {
  // Tissue, not plastic: a broad soft specular plus a faint warm sheen at grazing angles
  // (the velvety edge of a wet muscle belly).
  const belly = new THREE.MeshPhysicalMaterial({
    color: MUSCLE_COLOR,
    roughness: 0.44,
    metalness: 0,
    sheen: 0.45,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0xb85a4c),
    side: THREE.DoubleSide, // thin sheets (aponeuroses, retinacula) must stay visible from behind
    // While fading, the depth pre-pass already resolves which face is front-most, so three's
    // default back-then-front split for double-sided transparency would only add a draw call.
    forceSinglePass: true,
  });
  // Tendon and fascia: tighter, silvery sheen.
  const tendon = new THREE.MeshPhysicalMaterial({
    color: TENDON_COLOR,
    roughness: 0.36,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.35,
    sheenColor: new THREE.Color(0xf4f1ea),
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const bone = new THREE.MeshStandardMaterial({ color: BONE_COLOR, roughness: 0.78, metalness: 0 });
  // Depth pre-pass for fading meshes: writes depth only, slightly pushed back so the colour pass
  // (depthFunc LessEqual, no depth write) draws exactly the front-most fading surface once.
  // ponytail: the nearest fading shell owns depth except near zero opacity; showing all
  // overlapping translucent surfaces accurately would need order-independent transparency.
  const depth = new THREE.MeshBasicMaterial({
    colorWrite: false,
    alphaHash: true, // the nearly-invisible depth mask dissolves with the surface
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  return { belly, tendon, bone, depth };
}

/** Loads and builds the model; rejects with the loader's own error (see ui/errors.ts describeFailure). */
export function loadBody(url: string, catalog: Catalog, onProgress: (ratio: number) => void): Promise<BodyModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        try {
          resolve(buildModel(gltf.scene, catalog));
        } catch (err) {
          reject(err);
        }
      },
      (ev) => {
        if (ev.lengthComputable && ev.total > 0) onProgress(ev.loaded / ev.total);
      },
      (err) => reject(err), // the page turns it into a readable message (ui/errors.ts)
    );
  });
}

function leafMeshes(obj: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const loadedName = (m: THREE.Material | THREE.Material[]) => (Array.isArray(m) ? '' : m.name);

/** Turns a loaded glTF scene (nodes carrying `userData.src`) into a BodyModel. Exported for tests. */
export function buildModel(root: THREE.Object3D, catalog: Catalog): BodyModel {
  const base = baseMaterials();
  const byKey = new Map<string, MuscleEntry>();
  const occluders: THREE.Mesh[] = [];
  const loadedMaterials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  const unmapped: string[] = [];

  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (typeof o.userData.src === 'string') nodes.push(o);
  });

  for (const node of nodes) {
    const src = node.userData.src as string;
    const meshes = leafMeshes(node);
    for (const mesh of meshes) {
      geometries.add(mesh.geometry);
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => loadedMaterials.add(m));
    }

    const hit = src.startsWith('m:') ? catalog.byMesh(src) : undefined;
    if (!hit) {
      if (src.startsWith('m:')) unmapped.push(src);
      for (const mesh of meshes) {
        mesh.material = src.startsWith('b:') ? base.bone : base.belly;
        occluders.push(mesh);
      }
      continue;
    }

    const key = makeKey(hit.muscle.id, hit.side);
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        muscle: hit.muscle,
        side: hit.side,
        meshes: [],
        proxies: [],
        depth: base.depth.clone(),
        belly: fadeMaterial(base.belly.clone()),
        tendon: fadeMaterial(base.tendon.clone()),
        baseBelly: MUSCLE_COLOR.clone(),
        baseTendon: TENDON_COLOR.clone(),
      };
      byKey.set(key, entry);
    }
    for (const mesh of meshes) {
      const role = materialRole(hit.muscle.kind, loadedName(mesh.material));
      mesh.material = role === 'tendon' ? entry.tendon : entry.belly;
      const proxy = new THREE.Mesh(mesh.geometry, entry.depth);
      proxy.renderOrder = 1; // after every opaque mesh, before the transparent pass
      proxy.visible = false;
      proxy.matrixAutoUpdate = false;
      mesh.add(proxy);
      proxy.updateMatrixWorld();
      entry.meshes.push(mesh);
      entry.proxies.push(proxy);
    }
  }

  // The loader's own materials are fully replaced; free them.
  loadedMaterials.forEach((m) => m.dispose());
  if (unmapped.length) console.warn(`[atlas] ${unmapped.length} muscle nodes not in catalog`, unmapped);

  const entries = [...byKey.values()];

  return {
    root,
    entries,
    occluders,
    bone: base.bone,
    meshesOf: (muscleId, side) => byKey.get(makeKey(muscleId, side))?.meshes ?? [],
    dispose() {
      root.removeFromParent();
      geometries.forEach((g) => g.dispose());
      for (const e of entries) {
        e.belly.dispose();
        e.tendon.dispose();
        e.depth.dispose();
      }
      Object.values(base).forEach((m) => m.dispose());
    },
  };
}
