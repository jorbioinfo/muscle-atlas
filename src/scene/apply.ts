import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { isPickable, layerOpacity } from '../logic/layers.ts';
import type { BodyModel, MuscleEntry } from './model.ts';

export interface VisualState {
  slider: number;
  hovered: string | null; // 鍵為 '<id>:<Side>'
  selected: string[]; // 空陣列 = 未選取；在模型上點選為一個鍵，從搜尋選取為左右兩個鍵
  solo: boolean;
  heat: Map<string, number> | null;
}

export interface NodeVisual {
  opacity: number;
  visible: boolean;
  pickable: boolean;
  hovered: boolean;
  dimmed: boolean;
}

/** Pure: how one muscle entry (state key) should look for a given depth (0–1) and state. */
export function visualFor(key: string, depth: number, state: VisualState): NodeVisual {
  const hasSelection = state.selected.length > 0;
  const isSelected = hasSelection && state.selected.includes(key);
  const solo = state.solo && hasSelection;
  const opacity = solo ? (isSelected ? 1 : 0) : layerOpacity(depth, state.slider);
  const visible = opacity > 0;
  return {
    opacity,
    visible,
    pickable: visible && isPickable(opacity),
    hovered: visible && state.hovered === key,
    dimmed: hasSelection && !isSelected && !solo,
  };
}

const HOVER_EMISSIVE = 0.22;
const DIM_SATURATION = 0.12; // fraction of the original saturation kept when dimmed
const DIM_LIGHTNESS = 0.8;

const hsl = { h: 0, s: 0, l: 0 };
function setLook(mat: THREE.MeshStandardMaterial, baseColor: THREE.Color, v: NodeVisual) {
  if (v.dimmed) {
    baseColor.getHSL(hsl);
    mat.color.setHSL(hsl.h, hsl.s * DIM_SATURATION, hsl.l * DIM_LIGHTNESS);
  } else {
    mat.color.copy(baseColor);
  }
  if (v.hovered) mat.emissive.copy(mat.color).multiplyScalar(HOVER_EMISSIVE);
  else mat.emissive.setRGB(0, 0, 0);

  const transparent = v.opacity < 1;
  if (mat.transparent !== transparent) {
    mat.transparent = transparent;
    mat.depthWrite = !transparent;
    mat.needsUpdate = true; // switches between the opaque and blended program variants
  }
  mat.opacity = v.opacity;
}

function applyEntry(entry: MuscleEntry, v: NodeVisual) {
  setLook(entry.belly, entry.baseBelly, v);
  setLook(entry.tendon, entry.baseTendon, v);
  const fading = v.visible && v.opacity < 1;
  for (const m of entry.meshes) m.visible = v.visible;
  for (const p of entry.proxies) p.visible = fading;
}

export function applyState(model: BodyModel, catalog: Catalog, state: VisualState): void {
  for (const entry of model.entries) {
    applyEntry(entry, visualFor(entry.key, catalog.depthOf(entry.muscle), state));
  }
}
