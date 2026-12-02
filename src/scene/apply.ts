import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { clamp01 } from '../logic/clamp.ts';
import { isPickable, layerOpacity } from '../logic/layers.ts';
import { easeInOut, FAST_MS, IGNITE_MS, MOVE_MS, TweenValues } from '../logic/motion.ts';
import { fxOf } from './look.ts';
import { BONE_COLOR, setFade, type BodyModel, type MuscleEntry } from './model.ts';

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
/**
 * `c`: the entry's own colour (base, or heat when highlighted) before dimming / ghosting.
 * `lit`: true for a highlighted entry, which glows in its heat colour.
 */
function writeLook(out: Float64Array, i: number, v: NodeVisual, c: THREE.Color, ghost: boolean, lit: boolean) {
  const color = surfaceTmp;
  if (v.dimmed || ghost) {
    c.getHSL(hsl);
    if (ghost) {
      const sat = Math.min(GHOST_MAX_SATURATION, hsl.s * GHOST_SATURATION);
      color.setHSL(hsl.h, sat, Math.min(1, Math.max(GHOST_MIN_LIGHTNESS, hsl.l * GHOST_LIGHTNESS)));
    }
    else color.setHSL(hsl.h, hsl.s * DIM_SATURATION, hsl.l * DIM_LIGHTNESS);
  } else {
    color.copy(c);
  }

  const emissive = emissiveTmp;
  const rimColor = rimTmp;
  let rim = 0;
  if (lit && !v.dimmed) {
    emissive.copy(color).multiplyScalar(HEAT_EMISSIVE);
    rimColor.copy(color).lerp(WHITE, 0.25);
    rim = HEAT_RIM;
  } else {
    emissive.setRGB(0, 0, 0);
    rimColor.copy(SELECT_RIM_COLOR);
  }
  if (v.selected) {
    rimColor.copy(SELECT_RIM_COLOR);
    rim = SELECT_RIM;
    emissive.copy(color).multiplyScalar(SELECT_LIFT);
  }
  color.toArray(out, i);
  emissive.toArray(out, i + 3);
  rimColor.toArray(out, i + 6);
  out[i + 9] = rim;
  out[i + 10] = Number(ghost);
}

const surfaceTmp = new THREE.Color();
const emissiveTmp = new THREE.Color();
const rimTmp = new THREE.Color();
const heatTmp = new THREE.Color();
const tendonTmp = new THREE.Color();
const LOOK_SIZE = 11; // RGB surface, emissive and rim, then rim and ghost strengths
const lookTarget = new Float64Array(2 * LOOK_SIZE);
const opacityTarget = new Float64Array(1);
const hoverTarget = new Float64Array(1);

function entryTargets(entry: MuscleEntry, depth: number, state: VisualState) {
  const v = visualFor(entry.key, depth, state);
  const { heat, ghost } = heatLook(entry.key, state);
  const lit = heat !== null;
  const belly = lit ? heatColor(heat, heatTmp) : entry.baseBelly;
  const tendon = lit ? tendonTmp.copy(belly).lerp(entry.baseTendon, HEAT_TENDON_MIX) : entry.baseTendon;
  writeLook(lookTarget, 0, v, belly, ghost, lit);
  writeLook(lookTarget, LOOK_SIZE, v, tendon, ghost, lit);
  opacityTarget[0] = v.opacity;
  hoverTarget[0] = Number(v.hovered);
}

function drawLook(
  mat: THREE.MeshStandardMaterial, look: Float64Array, i: number, opacity: number, hover: number, fading: boolean,
) {
  const fx = fxOf(mat);
  mat.color.fromArray(look, i);
  mat.emissive.setRGB(
    look[i + 3]! + mat.color.r * HOVER_EMISSIVE * hover,
    look[i + 4]! + mat.color.g * HOVER_EMISSIVE * hover,
    look[i + 5]! + mat.color.b * HOVER_EMISSIVE * hover,
  );
  fx.rimColor.value.fromArray(look, i + 6);
  fx.rim.value = Math.max(look[i + 9]!, HOVER_RIM * hover);
  fx.ghost.value = look[i + 10]!;
  setFade(mat, fading);
  mat.opacity = opacity;
}

function drawEntry(entry: MuscleEntry, look: Float64Array, opacity: number, hover: number) {
  const visible = opacity > 0;
  const fading = opacity < 1 || look[10]! > 0;
  drawLook(entry.belly, look, 0, opacity, hover, fading);
  drawLook(entry.tendon, look, LOOK_SIZE, opacity, hover, fading);
  // Fade the depth mask as the surface vanishes so it cannot suddenly uncover another fading mesh.
  entry.depth.opacity = Math.min(1, opacity / 0.12);
  for (let i = 0; i < entry.meshes.length; i++) {
    entry.meshes[i]!.visible = visible;
    entry.proxies[i]!.visible = visible && fading;
  }
}

// While a highlight is on, bones step back into shadow so the lit muscles carry the picture.
// Lightness and saturation are scaled in HSL, so the bones stay bone-like rather than muddy.
const HEAT_BONE_LIGHTNESS = 0.82;
const HEAT_BONE_SATURATION = 0.6;
const boneTmp = new THREE.Color();
const boneHsl = { h: 0, s: 0, l: 0 };

const boneTarget = new Float64Array(3);

function boneColor(state: VisualState): Float64Array {
  boneTmp.copy(BONE_COLOR);
  if (state.heat) {
    boneTmp.getHSL(boneHsl);
    boneTmp.setHSL(boneHsl.h, boneHsl.s * HEAT_BONE_SATURATION, boneHsl.l * HEAT_BONE_LIGHTNESS);
  }
  boneTmp.toArray(boneTarget);
  return boneTarget;
}

/** Installs an exact state without motion (initialization and reduced-motion reference). */
export function applyState(model: BodyModel, catalog: Catalog, state: VisualState): void {
  model.bone.color.fromArray(boneColor(state));
  for (const entry of model.entries) {
    entryTargets(entry, catalog.depthOf(entry.muscle), state);
    drawEntry(entry, lookTarget, opacityTarget[0]!, hoverTarget[0]!);
  }
}

/** Display values live here; the state store and id pass always read the destination. */
export function createModelMotion(model: BodyModel, catalog: Catalog, initial: VisualState) {
  const entries = model.entries.map((entry) => {
    const depth = catalog.depthOf(entry.muscle);
    entryTargets(entry, depth, initial);
    drawEntry(entry, lookTarget, opacityTarget[0]!, hoverTarget[0]!);
    return {
      entry, depth, look: new TweenValues(lookTarget),
      opacity: new TweenValues(opacityTarget), hover: new TweenValues(hoverTarget),
    };
  });
  const bone = new TweenValues(boneColor(initial));
  model.bone.color.fromArray(bone.value);
  let slider = initial.slider;
  let heat = initial.heat;
  let selected = initial.selected;
  let solo = initial.solo;

  function advance(now: number) {
    let busy = false;
    if (bone.active) {
      busy = bone.advance(now);
      model.bone.color.fromArray(bone.value);
    }
    for (let i = 0; i < entries.length; i++) {
      const { entry, look, opacity, hover } = entries[i]!;
      if (!look.active && !opacity.active && !hover.active) continue;
      if (look.advance(now)) busy = true;
      if (opacity.advance(now)) busy = true;
      if (hover.advance(now)) busy = true;
      drawEntry(entry, look.value, opacity.value[0]!, hover.value[0]!);
    }
    return busy;
  }

  return {
    retarget(state: VisualState, now: number, instant: boolean, schedule?: ReadonlyMap<string, number>) {
      const heatChanged = heat !== state.heat;
      const selectionChanged = selected !== state.selected || solo !== state.solo;
      const peeled = slider !== state.slider;
      slider = state.slider;
      heat = state.heat;
      selected = state.selected;
      solo = state.solo;
      if (bone.retarget(boneColor(state), now, instant ? 0 : IGNITE_MS) && instant) model.bone.color.fromArray(bone.value);
      for (const { entry, depth, look, opacity, hover } of entries) {
        entryTargets(entry, depth, state);
        const delay = heatChanged ? (schedule?.get(entry.key) ?? 0) : 0;
        const lookMs = heatChanged ? IGNITE_MS : selectionChanged ? MOVE_MS : FAST_MS;
        const opacityMs = peeled && !heatChanged ? FAST_MS : lookMs;
        const changedLook = look.retarget(lookTarget, now + delay, instant ? 0 : lookMs, selectionChanged && !heatChanged ? easeInOut : undefined);
        const changedOpacity = opacity.retarget(opacityTarget, now + delay, instant ? 0 : opacityMs);
        const changedHover = hover.retarget(hoverTarget, now, instant ? 0 : FAST_MS);
        if (instant && (changedLook || changedOpacity || changedHover)) {
          drawEntry(entry, look.value, opacity.value[0]!, hover.value[0]!);
        }
      }
    },
    advance,
    finish() {
      advance(Infinity);
    },
  };
}
