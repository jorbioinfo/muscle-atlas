import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { clamp01 } from '../logic/clamp.ts';
import { isPickable, layerOpacity } from '../logic/layers.ts';
import { fxOf } from './look.ts';
import { BONE_COLOR, type BodyModel, type MuscleEntry } from './model.ts';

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
  /** Part of the current selection (drawn with the selection rim light). */
  selected: boolean;
}

/** Opacity cap for muscles left out of an active highlight: see-through, so lit deep muscles show. */
export const HEAT_GHOST_OPACITY = 0.18;

/**
 * Pure: an entry's part in an active highlight. `heat` is its intensity when highlighted;
 * `ghost` marks every other entry (except a selected one, e.g. picked from search), which is
 * drawn faint and desaturated.
 */
export function heatLook(key: string, state: VisualState): { heat: number | null; ghost: boolean } {
  if (!state.heat) return { heat: null, ghost: false };
  const heat = state.heat.get(key);
  if (heat !== undefined) return { heat, ghost: false };
  return { heat: null, ghost: !state.selected.includes(key) };
}

/**
 * Pure: how one muscle entry (state key) should look for a given depth (0–1) and state.
 * Picking rule while a highlight is active: highlighted entries follow the normal layer rule
 * (the slider still peels them; pickable when more than half opaque). Ghosts are capped at
 * HEAT_GHOST_OPACITY, below the pickable threshold, so a click goes through them to the lit
 * muscle behind — nothing see-through is ever selected.
 */
export function visualFor(key: string, depth: number, state: VisualState): NodeVisual {
  const hasSelection = state.selected.length > 0;
  const isSelected = hasSelection && state.selected.includes(key);
  const solo = state.solo && hasSelection;
  let opacity = solo ? (isSelected ? 1 : 0) : layerOpacity(depth, state.slider);
  if (heatLook(key, state).ghost) opacity = Math.min(opacity, HEAT_GHOST_OPACITY);
  const visible = opacity > 0;
  return {
    opacity,
    visible,
    pickable: visible && isPickable(opacity),
    hovered: visible && state.hovered === key,
    dimmed: hasSelection && !isSelected && !solo,
    selected: visible && isSelected,
  };
}

const HOVER_EMISSIVE = 0.3;
const HOVER_RIM = 0.5;
// Selection: a warm light grazing the selected muscle's edges, so its outline reads at a glance
// while its surface keeps its true colour; the rest keeps some colour, quieter.
const SELECT_RIM = 0.9;
const SELECT_RIM_COLOR = new THREE.Color(0xffd6c4);
const DIM_SATURATION = 0.14; // fraction of the original saturation kept when dimmed
const DIM_LIGHTNESS = 1.0;
const SELECT_LIFT = 0.06; // the selection is lifted a touch above its surroundings

// Ghosts keep a faint trace of their own hue (a muscle ghost stays dusty rose, never tendon-white),
// at the same quiet lightness and opacity.
const GHOST_SATURATION = 0.3;
const GHOST_MAX_SATURATION = 0.16;
const GHOST_LIGHTNESS = 1.15;
const GHOST_MIN_LIGHTNESS = 0.5; // pale enough that the faint shell still outlines the body
const HEAT_TENDON_MIX = 0.35; // how far a lit tendon leans back toward the tendon colour
// A lit muscle in a highlight glows from within a little and is edged in its own heat colour.
const HEAT_EMISSIVE = 0.22;
const HEAT_RIM = 0.8;

// Heat ramp, low → high: warm yellow → orange → red (stops in sRGB, blended in linear light).
const HEAT_STOPS = [new THREE.Color(0xf5c542), new THREE.Color(0xf08a2c), new THREE.Color(0xd92b22)];

/** Pure: heat colour for an intensity in 0–1 (clamped), written into `out`. */
export function heatColor(t: number, out: THREE.Color): THREE.Color {
  const x = clamp01(t) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(x));
  return out.lerpColors(HEAT_STOPS[i]!, HEAT_STOPS[i + 1]!, x - i);
}

const hsl = { h: 0, s: 0, l: 0 };
const WHITE = new THREE.Color(1, 1, 1);
const hoverTmp = new THREE.Color();
/**
 * `color`: the entry's own colour (base, or heat when highlighted) before dimming / ghosting.
 * `lit`: true for a highlighted entry, which glows in its heat colour.
 */
function setLook(mat: THREE.MeshStandardMaterial, v: NodeVisual, color: THREE.Color, ghost: boolean, lit: boolean) {
  const c = color;
  if (v.dimmed || ghost) {
    c.getHSL(hsl);
    if (ghost) {
      const sat = Math.min(GHOST_MAX_SATURATION, hsl.s * GHOST_SATURATION);
      mat.color.setHSL(hsl.h, sat, Math.min(1, Math.max(GHOST_MIN_LIGHTNESS, hsl.l * GHOST_LIGHTNESS)));
    }
    else mat.color.setHSL(hsl.h, hsl.s * DIM_SATURATION, hsl.l * DIM_LIGHTNESS);
  } else {
    mat.color.copy(c);
  }

  const fx = fxOf(mat);
  let rim = 0;
  if (lit && !v.dimmed) {
    mat.emissive.copy(mat.color).multiplyScalar(HEAT_EMISSIVE);
    fx.rimColor.value.copy(mat.color).lerp(WHITE, 0.25);
    rim = HEAT_RIM;
  } else {
    mat.emissive.setRGB(0, 0, 0);
    fx.rimColor.value.copy(SELECT_RIM_COLOR);
  }
  if (v.selected) {
    fx.rimColor.value.copy(SELECT_RIM_COLOR);
    rim = SELECT_RIM;
    mat.emissive.copy(mat.color).multiplyScalar(SELECT_LIFT);
  }
  if (v.hovered) {
    mat.emissive.add(hoverTmp.copy(mat.color).multiplyScalar(HOVER_EMISSIVE));
    rim = Math.max(rim, HOVER_RIM);
  }
  fx.rim.value = rim;
  fx.ghost.value = ghost ? 1 : 0;

  const transparent = v.opacity < 1;
  if (mat.transparent !== transparent) {
    mat.transparent = transparent;
    mat.depthWrite = !transparent;
    mat.needsUpdate = true; // switches between the opaque and blended program variants
  }
  mat.opacity = v.opacity;
}

const heatTmp = new THREE.Color();
const bellyTmp = new THREE.Color();
const tendonTmp = new THREE.Color();
function applyEntry(entry: MuscleEntry, v: NodeVisual, heat: { heat: number | null; ghost: boolean }) {
  let belly = entry.baseBelly;
  let tendon = entry.baseTendon;
  if (heat.heat !== null) {
    heatColor(heat.heat, heatTmp);
    belly = bellyTmp.copy(heatTmp);
    tendon = tendonTmp.copy(heatTmp).lerp(entry.baseTendon, HEAT_TENDON_MIX);
  }
  const lit = heat.heat !== null;
  setLook(entry.belly, v, belly, heat.ghost, lit);
  setLook(entry.tendon, v, tendon, heat.ghost, lit);
  const fading = v.visible && v.opacity < 1;
  for (const m of entry.meshes) m.visible = v.visible;
  for (const p of entry.proxies) p.visible = fading;
}

// While a highlight is on, bones step back into shadow so the lit muscles carry the picture.
// Lightness and saturation are scaled in HSL, so the bones stay bone-like rather than muddy.
const HEAT_BONE_LIGHTNESS = 0.82;
const HEAT_BONE_SATURATION = 0.6;
const boneTmp = new THREE.Color();
const boneHsl = { h: 0, s: 0, l: 0 };

export function applyState(model: BodyModel, catalog: Catalog, state: VisualState): void {
  boneTmp.copy(BONE_COLOR);
  if (state.heat) {
    boneTmp.getHSL(boneHsl);
    boneTmp.setHSL(boneHsl.h, boneHsl.s * HEAT_BONE_SATURATION, boneHsl.l * HEAT_BONE_LIGHTNESS);
  }
  if (!model.bone.color.equals(boneTmp)) model.bone.color.copy(boneTmp);
  for (const entry of model.entries) {
    applyEntry(entry, visualFor(entry.key, catalog.depthOf(entry.muscle), state), heatLook(entry.key, state));
  }
}
