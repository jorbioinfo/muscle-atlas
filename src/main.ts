import * as THREE from 'three';
import { loadCatalog } from './data/load.ts';
import type { Side } from './data/types.ts';
import { applyState, type VisualState } from './scene/apply.ts';
import { loadBody, type BodyModel } from './scene/model.ts';
import { createPicker } from './scene/picking.ts';
import { createViewer } from './scene/viewer.ts';
import { createSlider } from './ui/slider.ts';
import './style.css';

const MODEL_URL = `${import.meta.env.BASE_URL}models/body.glb`;

const catalog = loadCatalog();
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const loadingEl = document.querySelector<HTMLDivElement>('#loading')!;
const loadingFill = loadingEl.querySelector<HTMLDivElement>('.loading-fill')!;
const loadingText = loadingEl.querySelector<HTMLDivElement>('.loading-text')!;
const peelEl = document.querySelector<HTMLDivElement>('#peel')!;

export const viewer = createViewer(canvas);
let model: BodyModel | null = null;

/** The single source of truth for what the scene shows. Mutate only through setState. */
export const state: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };

export function setState(patch: Partial<VisualState>): void {
  Object.assign(state, patch);
  if (model) applyState(model, catalog, state);
  viewer.requestRender();
}

/** World-space bounds of every mesh behind the given state keys. */
export function boundsOf(keys: string[]): THREE.Box3 {
  const box = new THREE.Box3();
  if (!model) return box;
  for (const key of keys) {
    const [id, side] = key.split(':') as [string, Side];
    for (const mesh of model.meshesOf(id, side)) box.expandByObject(mesh);
  }
  return box;
}

function showProgress(ratio: number) {
  const pct = Math.round(ratio * 100);
  loadingFill.style.width = `${pct}%`;
  loadingText.textContent = `${pct}%`;
}

function showError(err: unknown) {
  const reason = err instanceof Error ? err.message : String(err);
  loadingEl.classList.add('error');
  const title = document.createElement('strong');
  title.textContent = '模型載入失敗';
  const detail = document.createElement('span');
  detail.textContent = reason;
  loadingText.replaceChildren(title, detail);
  console.error('[atlas] model load failed', err);
}

async function start() {
  const t0 = performance.now();
  model = await loadBody(MODEL_URL, catalog, showProgress);
  const tLoaded = performance.now();
  showProgress(1);

  viewer.scene.add(model.root);
  model.root.updateMatrixWorld(true);
  viewer.frame(new THREE.Box3().setFromObject(model.root));
  // Compile every program variant up front (opaque, blended fade, depth pre-pass) so neither
  // the first frame nor the first slider move hitches: a mid-fade state uses all of them.
  applyState(model, catalog, { ...state, slider: 0.1 });
  await viewer.renderer.compileAsync(viewer.scene, viewer.camera);
  applyState(model, catalog, state);
  const tReady = performance.now();

  const m = model;
  const picker = createPicker(viewer, m, catalog, () => state, {
    hover(key) {
      if (key !== state.hovered) setState({ hovered: key });
    },
    select(key) {
      if (key === null) {
        if (state.selected.length) setState({ selected: [] });
        return;
      }
      setState({ selected: [key] });
      viewer.focusOn(boundsOf([key]));
    },
  });

  createSlider(peelEl, (v) => setState({ slider: v }));
  peelEl.hidden = false;
  loadingEl.classList.add('done');
  viewer.requestRender();

  const timings = { loadMs: Math.round(tLoaded - t0), readyMs: Math.round(tReady - t0) };
  console.info('[atlas] ready', timings);

  if (import.meta.env.DEV) {
    Object.assign(window, {
      __atlas: { state, setState, viewer, model: m, catalog, picker, boundsOf, timings, THREE },
    });
  }
}

start().catch(showError);
