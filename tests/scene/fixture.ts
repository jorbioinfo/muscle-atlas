import * as THREE from 'three';
import { buildCatalog } from '../../src/data/catalog.ts';
import type { Muscle } from '../../src/data/types.ts';

const muscle = (id: string, layer: number, kind: Muscle['kind'], nodes: Muscle['meshes']): Muscle => ({
  id,
  nameEn: id,
  nameZh: null,
  kind,
  group: 'g',
  region: 'upper-limb',
  layer,
  meshes: nodes,
});

/** Tiny catalog: a superficial muscle (layer 1), a deep one (layer 3), a connective sheet (layer 2). */
export function fixtureCatalog() {
  return buildCatalog(
    [
      muscle('outer', 1, 'muscle', { L: ['m:Outer.l'] }),
      muscle('sheet', 2, 'connective', { L: ['m:Sheet.l'] }),
      muscle('inner', 3, 'muscle', { L: ['m:Inner.l'] }),
    ],
    [{ id: 'g', nameZh: 'g', actions: '', release: null }],
  );
}

const geo = () => new THREE.BoxGeometry(0.1, 0.1, 0.1);
const mat = (name: string) => Object.assign(new THREE.MeshStandardMaterial(), { name });

/** Mimics what GLTFLoader yields: nodes with userData.src, multi-primitive nodes as Groups. */
export function fixtureScene() {
  const root = new THREE.Group();
  // 'outer': belly + tendon primitives → Group with two meshes
  const outer = new THREE.Group();
  outer.userData.src = 'm:Outer.l';
  outer.add(new THREE.Mesh(geo(), mat('muscle')), new THREE.Mesh(geo(), mat('tendon')));
  // 'sheet': connective, single primitive on the muscle slot
  const sheet = new THREE.Mesh(geo(), mat('muscle'));
  sheet.userData.src = 'm:Sheet.l';
  const inner = new THREE.Mesh(geo(), mat('muscle'));
  inner.userData.src = 'm:Inner.l';
  const bone = new THREE.Mesh(geo(), mat('bone'));
  bone.userData.src = 'b:Femur.l';
  root.add(outer, sheet, inner, bone);
  return root;
}
