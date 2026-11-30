import * as THREE from 'three';
import { isSide, parseKey } from './data/keys.ts';
import { loadCatalog } from './data/load.ts';
import { resolveHighlight, validateHighlight, type HighlightFile } from './logic/highlight.ts';
import { decodeHighlightFragment } from './logic/link.ts';
import { applyState } from './scene/apply.ts';
import { chooseAzimuth, sensiblePolar, turnsFor } from './scene/facing.ts';
import { loadBody, type BodyModel } from './scene/model.ts';
import { createPicker, hoverNeedsRecheck, type Picker } from './scene/picking.ts';
import { createViewer, fitDistance, type Viewer } from './scene/viewer.ts';
import { getState, setState, subscribe, type VisualState } from './state.ts';
import { catalogLookups, createController, createLatest } from './controller.ts';
import { createCard, type Card } from './ui/card.ts';
import { displayName } from './ui/card-view.ts';
import { describeFailure, type FailureStage } from './ui/errors.ts';
import { createHeatList } from './ui/heat-list.ts';
import { dropLinkEntry, pickHighlightSource } from './ui/link-load.ts';
import {
  dropUninvolved,
  heatRows,
  isValidHighlightName,
  readHighlightResponse,
  unknownNote,
} from './ui/heat-view.ts';
import { createNotice } from './ui/notice.ts';
import { createSearch } from './ui/search.ts';
import { createSheet, sheetLabel } from './ui/sheet.ts';
import { isTypingTarget } from './ui/search-view.ts';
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
const sheetEl = document.querySelector<HTMLElement>('#sheet')!;
const sheetBar = document.querySelector<HTMLButtonElement>('#sheet-bar')!;
const uiEls = [peelEl, searchEl, cardEl, heatEl, noticeEl, creditEl];

let viewer: Viewer | null = null;
let model: BodyModel | null = null;
let picker: Picker | null = null;
let disposed = false;
const cleanups: (() => void)[] = [];

// The static line index.html shows until this script runs (it stays if the script never loads).
document.getElementById('boot')?.remove();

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

/** Start-up failures: one readable Chinese line on the overlay (describeFailure), the raw error in the console. */
function showError(stage: FailureStage, err: unknown) {
  const text = describeFailure(stage, err, MODEL_URL);
  overlay.classList.add('error');
  const t = document.createElement('strong');
  t.textContent = text.title;
  const detail = document.createElement('span');
  detail.textContent = text.detail;
  loadingText.replaceChildren(t, detail);
  console.error(`[atlas] ${text.title}`, err);
}

function hideOverlay() {
  overlay.classList.add('done');
  overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
  setTimeout(() => overlay.remove(), 600); // in case no transition runs (reduced motion, hidden tab)
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** World-space bounds of every mesh behind the given state keys. */
export function boundsOf(keys: string[]): THREE.Box3 {
  const box = new THREE.Box3();
  if (!model) return box;
  for (const key of keys) {
    const { id, side } = parseKey(key);
    if (isSide(side)) for (const mesh of model.meshesOf(id, side)) box.expandByObject(mesh);
  }
  return box;
}

async function start() {
  try {
    viewer = createViewer(canvas);
  } catch (err) {
    showError('start', err);
    return;
  }
  const v = viewer;

  const t0 = performance.now();
  let m: BodyModel;
  try {
    m = await loadBody(MODEL_URL, catalog, showProgress);
  } catch (err) {
    if (!disposed) showError('model', err);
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
    let glideTo = getState().slider; // where the slider is heading (a pick's reveal position)
    const stopGlide = () => {
      if (glide) cancelAnimationFrame(glide);
      glide = 0;
    };
    cleanups.push(stopGlide);
    const slider: Slider = createSlider(
      peelEl,
      (value) => {
        stopGlide();
        glideTo = value;
        ctrl.userSlider(value);
      },
      getState().slider,
    );

    // --- 全身: back to the opening whole-body view (also the `0` key) ----------------------
    const homeBtn = document.createElement('button');
    homeBtn.type = 'button';
    homeBtn.className = 'text-btn peel-home';
    homeBtn.textContent = '全身';
    homeBtn.title = '回到全身（0）';
    homeBtn.setAttribute('aria-label', '回到全身視角');
    homeBtn.addEventListener('click', () => v.home(bodyBox));
    peelEl.prepend(homeBtn); // shown left of the slider: first in tab order too
    const onHomeKey = (e: KeyboardEvent) => {
      if (e.key !== '0' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return; // ⌘0 is the browser's zoom reset
      if (isTypingTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      v.home(bodyBox);
    };
    window.addEventListener('keydown', onHomeKey);
    cleanups.push(() => window.removeEventListener('keydown', onHomeKey));

    function glideSlider(to: number) {
      stopGlide();
      glideTo = to;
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
    /**
     * A search or list pick turns the camera to the side the muscle is seen from: the picker's own
     * id pass, at the slider position the pick glides to, from the current view and from the turns
     * turnsFor allows (both sides: front or back only); chooseAzimuth decides. A click needs none.
     */
    async function focusFacing(keys: string[]) {
      const box = boundsOf(keys);
      if (box.isEmpty() || !picker) return v.focusOn(box);
      const aim = box.getCenter(new THREE.Vector3());
      const offset = new THREE.Spherical().setFromVector3(v.camera.position.clone().sub(v.controls.target));
      const radius = fitDistance(box.getBoundingSphere(new THREE.Sphere()).radius, v.camera.fov); // framed as the focus will be
      const sides = new Set(keys.map((k) => parseKey(k).side));
      const turns = turnsFor(sides.has('L') && sides.has('R'));
      const eyes = turns.map((turn) =>
        new THREE.Vector3().setFromSphericalCoords(radius, sensiblePolar(offset.phi), offset.theta + turn).add(aim),
      );
      const seen = await picker.countVisible(keys, { ...getState(), slider: glideTo, selected: keys, solo: false }, eyes, aim);
      const still = getState().selected;
      if (disposed || still.length !== keys.length || still.some((k, i) => k !== keys[i])) return; // picked again or closed meanwhile
      v.focusOn(box, { azimuth: chooseAzimuth(offset.theta, turns, seen) });
    }

    const ctrl = createController({
      getState,
      setState,
      ...catalogLookups(catalog), // revealOf: a floor muscle glides to where it is uncovered, not to 1
      glideSlider,
      focus: (keys, face) => (face ? void focusFacing(keys) : v.focusOn(boundsOf(keys))),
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
        const muscle = key ? catalog.byId(parseKey(key).id) : undefined;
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
    const sheet = createSheet(sheetEl, sheetBar);
    cleanups.push(() => sheet.dispose());

    // --- highlight ("heat map") --------------------------------------------------------------
    /** Drops `?highlight=` and the `#h=` link entry, so a reload does not bring the highlight back. */
    function dropUrlParam() {
      const url = new URL(window.location.href);
      const hash = dropLinkEntry(url.hash);
      if (!url.searchParams.has('highlight') && hash === url.hash) return;
      url.searchParams.delete('highlight');
      url.hash = hash;
      window.history.replaceState(window.history.state, '', url);
    }
    const highlightRequests = createLatest();
    /** What the phone sheet's bar says about the current highlight list. */
    let heatSummary: { title: string; count: number } | null = null;
    /** What a highlight call did: sided keys lit, and the keys the catalog does not know. */
    interface HighlightResult {
      lit: number;
      unknown: string[];
    }
    /** Applies a highlight, or clears it with null. `lit` 0 with a file: the model was left as it was. */
    function setHighlight(file: HighlightFile | null): HighlightResult {
      if (!file) {
        heatSummary = null;
        // Only an active highlight is cleared: never drop a normal selection or move the camera.
        if (ctrl.clearHeat()) picker?.refreshHover();
        heatList.set(null);
        dropUrlParam();
        return { lit: 0, unknown: [] };
      }
      const resolved = dropUninvolved(resolveHighlight(file, catalog));
      const note = unknownNote(resolved); // on screen only the count: ids never appear in the UI
      if (resolved.unknown.length) console.warn('[atlas] highlight: unknown keys', resolved.unknown);
      if (!resolved.intensities.size) {
        notice.show(note ?? '亮起檔案中沒有可標示的肌肉'); // nothing to light: leave the model as it is
        return { lit: 0, unknown: [...resolved.unknown] };
      }
      const rows = heatRows(resolved, catalog);
      heatList.set({ title: file.title ?? '亮起的肌肉', rows, note });
      heatSummary = { title: file.title ?? '亮起的肌肉', count: rows.length };
      ctrl.setHeat(resolved.intensities);
      picker?.refreshHover();
      return { lit: resolved.intensities.size, unknown: [...resolved.unknown] };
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

    /** Lights the analysis in the address bar's `#h=` entry; it stays there, so a reload shows it again. */
    async function loadHighlightFragment() {
      // Same latest-wins guard as the ?highlight= fetch: a newer link or highlight() call wins.
      await highlightRequests.run(
        () =>
          decodeHighlightFragment(window.location.hash).then(
            (file) => ({ file }),
            (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
          ),
        (got) => {
          if (disposed) return;
          if ('error' in got) notice.show(got.error); // model untouched
          else if (got.file) setHighlight(got.file);
        },
      );
    }
    const loadFromAddress = () => {
      const source = pickHighlightSource(window.location.search, window.location.hash);
      if (source === 'fragment') void loadHighlightFragment();
      else if (source === 'param') void loadHighlightParam();
    };
    const onHashChange = () => {
      if (pickHighlightSource('', window.location.hash) === 'fragment') void loadHighlightFragment();
    };

    /**
     * The single entry point for future analysis results: a highlight file object, or null to
     * clear. Returns { lit, unknown } so a producer sees unrecognised keys without devtools.
     * A highlight it replaces or clears no longer comes back from the address bar on reload.
     */
    const api = {
      ready: true,
      highlight(file: HighlightFile | null): HighlightResult {
        highlightRequests.begin();
        if (file === null) return setHighlight(null);
        let valid: HighlightFile;
        try {
          valid = validateHighlight(file);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          notice.show(msg);
          console.warn('[atlas] highlight rejected:', msg);
          return { lit: 0, unknown: [] };
        }
        const result = setHighlight(valid);
        if (result.lit) dropUrlParam(); // the old ?highlight= file is no longer what is shown
        return result;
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
      const muscle = s.selected[0] === undefined ? undefined : catalog.byId(parseKey(s.selected[0]).id);
      sheet.set(sheetLabel({ muscle: muscle ? displayName(muscle) : null, heat: s.heat ? heatSummary : null }));
    };
    let pickState: VisualState = { ...getState(), selected: [...getState().selected] };
    cleanups.push(
      subscribe((s) => {
        applyState(m, catalog, s);
        v.requestRender();
        syncPanels(s);
        // A slider, solo or selection change can peel away (or uncover) what the resting pointer is
        // over: re-pick without forgetting the hover first (no blink during glides or key repeat).
        if (hoverNeedsRecheck(pickState, s)) {
          pickState = { ...s, selected: [...s.selected] };
          picker?.recheckHover();
        }
      }),
    );
    applyState(m, catalog, getState());
    syncPanels(getState());

    Object.assign(window, { muscleAtlas: api });
    cleanups.push(() => Reflect.deleteProperty(window, 'muscleAtlas'));
    window.dispatchEvent(new Event('muscleatlas:ready'));
    loadFromAddress();
    window.addEventListener('hashchange', onHashChange);
    cleanups.push(() => window.removeEventListener('hashchange', onHashChange));

    uiEls.forEach((e) => (e.hidden = false));
    hideOverlay();
    v.intro(bodyBox, reducedMotion.matches); // one slow push-in as the model appears
  } catch (err) {
    if (!disposed) showError('start', err);
    return;
  }
  const tReady = performance.now();

  const timings = { loadMs: Math.round(tLoaded - t0), readyMs: Math.round(tReady - t0) };

  if (import.meta.env.DEV) {
    console.info('[atlas] ready', timings);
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
