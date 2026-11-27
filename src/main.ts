import * as THREE from 'three';
import { loadCatalog } from './data/load.ts';
import type { Side } from './data/types.ts';
import { resolveHighlight, type HighlightFile } from './logic/highlight.ts';
import { applyState } from './scene/apply.ts';
import { loadBody, type BodyModel } from './scene/model.ts';
import { createPicker, type Picker } from './scene/picking.ts';
import { createViewer, type Viewer } from './scene/viewer.ts';
import { getState, setState, subscribe, type VisualState } from './state.ts';
import { createController, createLatest } from './controller.ts';
import { createCard, type Card } from './ui/card.ts';
import { createHeatList } from './ui/heat-list.ts';
import {
  dropUninvolved,
  heatRows,
  isValidHighlightName,
  readHighlightResponse,
  unknownNote,
  validateHighlight,
} from './ui/heat-view.ts';
import { createNotice } from './ui/notice.ts';
import { createSearch } from './ui/search.ts';
import { createSlider, type Slider } from './ui/slider.ts';
import { createTooltip, tooltipLabel } from './ui/tooltip.ts';
import './style.css';

const MODEL_URL = `${import.meta.env.BASE_URL}models/body.glb`;

const catalog = loadCatalog();
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const peelEl = document.querySelector<HTMLDivElement>('#peel')!;
const searchEl = document.querySelector<HTMLDivElement>('#search')!;
const cardEl = document.querySelector<HTMLElement>('#card')!;
const heatEl = document.querySelector<HTMLElement>('#heat')!;
const noticeEl = document.querySelector<HTMLElement>('#notice')!;
const creditEl = document.querySelector<HTMLElement>('#credit')!;
const uiEls = [peelEl, searchEl, cardEl, heatEl, noticeEl, creditEl];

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

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SIDES: Side[] = ['L', 'R', 'M'];
const keysOf = (muscleId: string): string[] => {
  const m = catalog.byId(muscleId);
  return m ? SIDES.filter((s) => m.meshes[s]?.length).map((s) => `${m.id}:${s}`) : [];
};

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
    const bodyBox = new THREE.Box3().setFromObject(m.root);
    v.frame(bodyBox);

    // --- slider: user drags set it directly; a pick glides it ------------------------------
    let glide = 0;
    const stopGlide = () => {
      if (glide) cancelAnimationFrame(glide);
      glide = 0;
    };
    cleanups.push(stopGlide);
    const slider: Slider = createSlider(
      peelEl,
      (value) => {
        stopGlide();
        ctrl.userSlider(value);
      },
      getState().slider,
    );
    function glideSlider(to: number) {
      stopGlide();
      const from = getState().slider;
      if (reducedMotion.matches || Math.abs(to - from) < 1e-3) {
        setState({ slider: to });
        slider.set(to);
        return;
      }
      const t0 = performance.now();
      const ms = 420;
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / ms);
        const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        const value = from + (to - from) * e;
        setState({ slider: value });
        slider.set(value);
        glide = t < 1 ? requestAnimationFrame(step) : 0;
      };
      glide = requestAnimationFrame(step);
    }

    // --- selection ------------------------------------------------------------------------
    const ctrl = createController({
      getState,
      setState,
      depthOf: (id) => {
        const muscle = catalog.byId(id);
        return muscle ? catalog.depthOf(muscle) : undefined;
      },
      keysOf,
      glideSlider,
      focus: (keys) => v.focusOn(boundsOf(keys)),
      clearFocus: () => v.clearFocus(),
    });

    const tooltip = createTooltip();
    cleanups.push(() => tooltip.dispose());
    const onCanvasMove = (e: PointerEvent) => tooltip.move(e.clientX, e.clientY);
    canvas.addEventListener('pointermove', onCanvasMove);
    cleanups.push(() => canvas.removeEventListener('pointermove', onCanvasMove));

    picker = createPicker(v, m, catalog, getState, {
      hover(key, node) {
        if (key !== getState().hovered) setState({ hovered: key });
        const muscle = key ? catalog.byId(key.split(':')[0]!) : undefined;
        const hit = node ? catalog.byMesh(node) : undefined;
        tooltip.show(muscle ? tooltipLabel(hit?.muscle === muscle ? hit : { muscle }) : null);
      },
      select(key) {
        if (key === null) ctrl.deselect();
        else ctrl.selectKeys([key]);
      },
    });

    const card: Card = createCard(cardEl, catalog, {
      solo: (on) => ctrl.setSolo(on),
      close: () => ctrl.deselect(),
    });
    cleanups.push(createSearch(searchEl, catalog, (id) => ctrl.selectMuscle(id)));
    const notice = createNotice(noticeEl);
    cleanups.push(() => notice.dispose());

    // --- highlight ("heat map") --------------------------------------------------------------
    function dropUrlParam() {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('highlight')) return;
      url.searchParams.delete('highlight');
      window.history.replaceState(window.history.state, '', url);
    }
    const highlightRequests = createLatest();
    function setHighlight(file: HighlightFile | null) {
      if (!file) {
        // Only an active highlight is cleared: never drop a normal selection or move the camera.
        if (ctrl.clearHeat()) picker?.refreshHover();
        heatList.set(null);
        dropUrlParam();
        return;
      }
      const resolved = dropUninvolved(resolveHighlight(file, catalog));
      const note = unknownNote(resolved);
      if (!resolved.intensities.size) {
        notice.show(note ?? '亮起檔案中沒有可標示的肌肉'); // nothing to light: leave the model as it is
        return;
      }
      heatList.set({ title: file.title ?? '亮起的肌肉', rows: heatRows(resolved, catalog), note });
      ctrl.setHeat(resolved.intensities);
      picker?.refreshHover();
    }
    const heatList = createHeatList(heatEl, {
      pick(row) {
        ctrl.selectRow(row);
        card.focus(); // keyboard users land in the card they just opened
      },
      clear: () => setHighlight(null),
    });

    async function loadHighlightParam() {
      const name = new URLSearchParams(window.location.search).get('highlight');
      if (name === null) return;
      if (!isValidHighlightName(name)) {
        notice.show('亮起檔名只能包含英文字母、數字、連字號（-）與底線（_）');
        return;
      }
      // A highlight() call made while this fetch is in flight wins over the late result.
      await highlightRequests.run(
        async () => {
          try {
            const res = await fetch(`${import.meta.env.BASE_URL}highlights/${name}.json`, { cache: 'no-store' });
            const text = await res.text().catch(() => '');
            return { res, text };
          } catch {
            return null;
          }
        },
        (got) => {
          if (disposed) return;
          if (!got) {
            notice.show(`無法讀取亮起檔案：${name}.json`);
            return;
          }
          const { res, text } = got;
          try {
            const file = readHighlightResponse(
              { ok: res.ok, status: res.status, contentType: res.headers.get('content-type') ?? '', text },
              name,
            );
            setHighlight(file);
          } catch (err) {
            notice.show(err instanceof Error ? err.message : String(err));
          }
        },
      );
    }

    /** The single entry point for future analysis results: a highlight file object, or null to clear. */
    const api = {
      highlight(file: HighlightFile | null): void {
        highlightRequests.begin();
        if (file === null) {
          setHighlight(null);
          return;
        }
        try {
          setHighlight(validateHighlight(file));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          notice.show(msg);
          console.warn('[atlas] highlight rejected:', msg);
        }
      },
    };

    // Compile every program variant up front (opaque, blended fade, depth pre-pass, id pass) so
    // neither the first frame, the first slider move nor the first hover hitches.
    applyState(m, catalog, { ...getState(), slider: 0.1 });
    await v.renderer.compileAsync(v.scene, v.camera);
    if (disposed) return; // a hot reload tore everything down during compilation
    picker.warmUp();

    let shownSolo: boolean | null = null;
    let shownList: boolean | null = null;
    const syncPanels = (s: VisualState) => {
      card.show(s.selected); // no-op unless the selection changed
      if (s.solo !== shownSolo) card.setSolo((shownSolo = s.solo));
      const list = !!s.heat && !s.selected.length;
      if (list !== shownList) {
        const wasInCard = cardEl.contains(document.activeElement);
        heatList.setOpen((shownList = list));
        // Back from a card opened from the list (or the list replaced under it by a new
        // highlight): focus stays in the panel, on the row that opened the card when it still exists.
        if (list && wasInCard) heatList.focusRow();
      }
      card.setReturn(!!s.heat);
    };
    cleanups.push(
      subscribe((s) => {
        applyState(m, catalog, s);
        v.requestRender();
        syncPanels(s);
      }),
    );
    applyState(m, catalog, getState());
    syncPanels(getState());

    Object.assign(window, { muscleAtlas: api });
    cleanups.push(() => Reflect.deleteProperty(window, 'muscleAtlas'));
    void loadHighlightParam();

    uiEls.forEach((e) => (e.hidden = false));
    hideOverlay();
    v.intro(bodyBox, reducedMotion.matches); // one slow push-in as the model appears
  } catch (err) {
    if (!disposed) showError('無法啟動 3D 顯示', err);
    return;
  }
  const tReady = performance.now();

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
  // The store outlives a hot reload; drop what only the torn-down UI could show or undo.
  setState({ hovered: null, selected: [], solo: false, heat: null });
  picker?.dispose();
  model?.dispose();
  viewer?.dispose();
  for (const e of uiEls) {
    e.hidden = true;
    if (e !== creditEl) e.replaceChildren();
    e.classList.remove('is-open');
  }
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
