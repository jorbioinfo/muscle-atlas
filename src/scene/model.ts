import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Catalog, Muscle, Side } from '../data/types.ts';

/** Everything belonging to one muscle on one side (state key '<muscleId>:<Side>'). */
export interface MuscleEntry {
  key: string;
  muscle: Muscle;
  side: Side;
  meshes: THREE.Mesh[];
  /** Depth-only twins of `meshes` (children of them), drawn while the entry is fading. */
  proxies: THREE.Mesh[];
  /** Per-entry material clones: share the base materials' shader programs, differ only in uniforms. */
  belly: THREE.MeshStandardMaterial;
  tendon: THREE.MeshStandardMaterial;
  baseBelly: THREE.Color;
  baseTendon: THREE.Color;
}

export interface BodyModel {
  root: THREE.Object3D;
  meshesOf(muscleId: string, side: Side): THREE.Mesh[];
  allMuscleMeshes(): THREE.Mesh[];
  entries: MuscleEntry[];
  entryOf(key: string): MuscleEntry | undefined;
  /** Always-visible, never-pickable meshes: bones, plus any muscle node missing from the catalog. */
  occluders: THREE.Mesh[];
}

export const MUSCLE_COLOR = new THREE.Color(0xa8443a);
export const TENDON_COLOR = new THREE.Color(0xe4dccd);
export const BONE_COLOR = new THREE.Color(0x8f8a80);

export const entryKey = (muscleId: string, side: Side) => `${muscleId}:${side}`;

function baseMaterials() {
  const belly = new THREE.MeshStandardMaterial({
    color: MUSCLE_COLOR,
    roughness: 0.52,
    metalness: 0,
    side: THREE.DoubleSide, // thin sheets (aponeuroses, retinacula) must stay visible from behind
    // While fading, the depth pre-pass already resolves which face is front-most, so three's
    // default back-then-front split for double-sided transparency would only add a draw call.
    forceSinglePass: true,
  });
  const tendon = new THREE.MeshStandardMaterial({
    color: TENDON_COLOR,
    roughness: 0.38,
    metalness: 0,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const bone = new THREE.MeshStandardMaterial({ color: BONE_COLOR, roughness: 0.78, metalness: 0 });
  // Depth pre-pass for fading meshes: writes depth only, slightly pushed back so the colour pass
  // (depthFunc LessEqual, no depth write) draws exactly the front-most fading surface once.
  const depth = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  return { belly, tendon, bone, depth };
}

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
      (err) => reject(describeLoadError(err, url)),
    );
  });
}

/** A missing file can come back as an HTML page (dev-server fallback) and fail as JSON; say so plainly. */
function describeLoadError(err: unknown, url: string): Error {
  if (err instanceof SyntaxError) return new Error(`找不到模型檔，或檔案不是有效的 glb：${url}`);
  return err instanceof Error ? err : new Error(String(err));
}

function leafMeshes(obj: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  obj.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const isTendonMaterial = (m: THREE.Material | THREE.Material[]) =>
  !Array.isArray(m) && m.name === 'tendon';

function buildModel(root: THREE.Object3D, catalog: Catalog): BodyModel {
  const base = baseMaterials();
  const byKey = new Map<string, MuscleEntry>();
  const occluders: THREE.Mesh[] = [];
  const loadedMaterials = new Set<THREE.Material>();
  const unmapped: string[] = [];

  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (typeof o.userData.src === 'string') nodes.push(o);
  });

  for (const node of nodes) {
    const src = node.userData.src as string;
    const meshes = leafMeshes(node);
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => loadedMaterials.add(m));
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

    const key = entryKey(hit.muscle.id, hit.side);
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        muscle: hit.muscle,
        side: hit.side,
        meshes: [],
        proxies: [],
        belly: base.belly.clone(),
        tendon: base.tendon.clone(),
        baseBelly: MUSCLE_COLOR.clone(),
        baseTendon: TENDON_COLOR.clone(),
      };
      byKey.set(key, entry);
    }
    for (const mesh of meshes) {
      mesh.material = isTendonMaterial(mesh.material) ? entry.tendon : entry.belly;
      mesh.userData.entryKey = key;
      const proxy = new THREE.Mesh(mesh.geometry, base.depth);
      proxy.renderOrder = 1; // after every opaque mesh, before the transparent pass
      proxy.visible = false;
      proxy.matrixAutoUpdate = false;
      proxy.userData.isDepthProxy = true;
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
  const all = entries.flatMap((e) => e.meshes);

  return {
    root,
    entries,
    occluders,
    entryOf: (key) => byKey.get(key),
    meshesOf: (muscleId, side) => byKey.get(entryKey(muscleId, side))?.meshes ?? [],
    allMuscleMeshes: () => all,
  };
}
