import * as THREE from 'three';
import { loadCatalog } from './data/load.ts';
import type { Side } from './data/types.ts';
import { applyState } from './scene/apply.ts';
import { loadBody, type BodyModel } from './scene/model.ts';
import { createPicker, type Picker } from './scene/picking.ts';
import { createViewer, type Viewer } from './scene/viewer.ts';
import { getState, setState, subscribe } from './state.ts';
import { createSlider } from './ui/slider.ts';
import './style.css';

const MODEL_URL = `${import.meta.env.BASE_URL}models/body.glb`;

const catalog = loadCatalog();
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const peelEl = document.querySelector<HTMLDivElement>('#peel')!;

let viewer: Viewer | null = null;
let model: BodyModel | null = null;
let picker: Picker | null = null;
let disposed = false;
const cleanups: (() => void)[] = [];

// --- loading / error overlay (built here so a hot reload can rebuild it) ---------------------
const overlay = document.createElement('div');
overlay.className = 'loading';
overlay.setAttribute('role', 'status');
overlay.setAttribute('aria-live', 'polite');
overlay.innerHTML = '<div class="loading-bar"><div class="loading-fill"></div></div><div class="loading-text">0%</div>';
document.body.append(overlay);
const loadingFill = overlay.querySelector<HTMLDivElement>('.loading-fill')!;
const loadingText = overlay.querySelector<HTMLDivElement>('.loading-text')!;
cleanups.push(() => overlay.remove());

function showProgress(ratio: number) {
  const pct = Math.round(ratio * 100);
  loadingFill.style.width = `${pct}%`;
  loadingText.textContent = `${pct}%`;
}

function showError(title: string, err: unknown) {
  const reason = err instanceof Error ? err.message : String(err);
  overlay.classList.add('error');
  const t = document.createElement('strong');
  t.textContent = title;
  const detail = document.createElement('span');
  detail.textContent = reason;
  loadingText.replaceChildren(t, detail);
  console.error(`[atlas] ${title}`, err);
}

function hideOverlay() {
  overlay.classList.add('done');
  overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
  setTimeout(() => overlay.remove(), 600); // in case no transition runs (reduced motion, hidden tab)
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

async function start() {
  try {
    viewer = createViewer(canvas);
  } catch (err) {
    showError('無法啟動 3D 顯示', err);
    return;
  }
  const v = viewer;

  const t0 = performance.now();
  let m: BodyModel;
  try {
    m = await loadBody(MODEL_URL, catalog, showProgress);
  } catch (err) {
    if (!disposed) showError('模型載入失敗', err);
    return;
  }
  if (disposed) {
    m.dispose(); // a hot reload happened while loading
    return;
  }
  model = m;
  const tLoaded = performance.now();
  showProgress(1);

  try {
    v.scene.add(m.root);
    m.root.updateMatrixWorld(true);
    v.frame(new THREE.Box3().setFromObject(m.root));

    picker = createPicker(v, m, catalog, getState, {
      hover(key) {
        if (key !== getState().hovered) setState({ hovered: key });
      },
      select(key) {
        if (key === null) {
          if (getState().selected.length) setState({ selected: [] });
          v.clearFocus();
          return;
        }
        setState({ selected: [key] });
        v.focusOn(boundsOf([key]));
      },
    });

    // Compile every program variant up front (opaque, blended fade, depth pre-pass, id pass) so
    // neither the first frame, the first slider move nor the first hover hitches.
    applyState(m, catalog, { ...getState(), slider: 0.1 });
    await v.renderer.compileAsync(v.scene, v.camera);
    if (disposed) return; // a hot reload tore everything down during compilation
    picker.warmUp();

    cleanups.push(
      subscribe((s) => {
        applyState(m, catalog, s);
        v.requestRender();
      }),
    );
    applyState(m, catalog, getState());
  } catch (err) {
    if (!disposed) showError('無法啟動 3D 顯示', err);
    return;
  }
  const tReady = performance.now();

  createSlider(peelEl, (value) => setState({ slider: value }), getState().slider);
  peelEl.hidden = false;
  hideOverlay();
  v.requestRender();

  const timings = { loadMs: Math.round(tLoaded - t0), readyMs: Math.round(tReady - t0) };
  console.info('[atlas] ready', timings);

  if (import.meta.env.DEV) {
    Object.assign(window, {
      __atlas: { getState, setState, viewer: v, model: m, catalog, picker, boundsOf, timings, THREE },
    });
    cleanups.push(() => Reflect.deleteProperty(window, '__atlas'));
  }
}

function teardown() {
  disposed = true;
  cleanups.splice(0).forEach((fn) => fn());
  picker?.dispose();
  model?.dispose();
  viewer?.dispose();
  peelEl.hidden = true;
  peelEl.replaceChildren();
  // The old context was force-lost; the next module instance needs a fresh canvas.
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  picker = null;
  model = null;
  viewer = null;
}

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(teardown);
}

void start();
