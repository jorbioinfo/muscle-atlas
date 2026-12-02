import * as THREE from 'three';
import { isSide, parseKey } from './data/keys.ts';
import { loadCatalog } from './data/load.ts';
import { isDemoName, resolveHighlight, validateHighlight, type HighlightFile } from './logic/highlight.ts';
import { theatreEntry } from './logic/theatre.ts';
import { decodeHighlightFragment } from './logic/link.ts';
import { heatSchedule } from './logic/motion.ts';
import { createModelMotion, type VisualState } from './scene/apply.ts';
import { chooseAzimuth, sensiblePolar, turnsFor } from './scene/facing.ts';
import { loadBody, type BodyModel } from './scene/model.ts';
import { createPicker, hoverNeedsRecheck, type Picker } from './scene/picking.ts';
import { createViewer, fitDistance, type Viewer } from './scene/viewer.ts';
import { getState, setState, subscribe } from './state.ts';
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
import { createUiMotion } from './ui/motion.ts';
import { createNotice } from './ui/notice.ts';
import { createSearch } from './ui/search.ts';
import { createSheet, sheetLabel } from './ui/sheet.ts';
import { isTypingTarget } from './ui/search-view.ts';
import { createSlider, type Slider } from './ui/slider.ts';
import { createTooltip, tooltipLabel } from './ui/tooltip.ts';
import { createTheatre } from './ui/theatre.ts';
import './style.css';
import './theatre.css';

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
let modelMotion: ReturnType<typeof createModelMotion> | undefined;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const uiMotion = createUiMotion(reducedMotion);
const cleanups: (() => void)[] = [() => uiMotion.dispose()];

// The static line index.html shows until this script runs (it stays if the script never loads).
document.getElementById('boot')?.remove();

// --- loading / error overlay (built here so a hot reload can rebuild it) ---------------------
const overlay = document.createElement('div');
overlay.className = 'loading';
overlay.setAttribute('role', 'status');
overlay.setAttribute('aria-live', 'polite');
overlay.innerHTML = '<div class="loading-bar"><div class="loading-fill"></div></div><div class="loading-message"><div class="loading-text">0%</div></div>';
document.body.append(overlay);
const loadingFill = overlay.querySelector<HTMLDivElement>('.loading-fill')!;
const loadingText = overlay.querySelector<HTMLDivElement>('.loading-text')!;
cleanups.push(() => overlay.remove());

function showProgress(ratio: number) {
  const pct = Math.round(ratio * 100);
  loadingFill.style.setProperty('--progress', String(ratio));
  loadingText.textContent = `${pct}%`;
}

/** Start-up failures: one readable Chinese line on the overlay (describeFailure), the raw error in the console. */
function showError(stage: FailureStage, err: unknown) {
  const text = describeFailure(stage, err, MODEL_URL);
  const t = document.createElement('strong');
  t.textContent = text.title;
  const detail = document.createElement('span');
  detail.textContent = text.detail;
  uiMotion.swap(loadingText, () => {
    overlay.classList.add('error');
    loadingText.replaceChildren(t, detail);
  });
  console.error(`[atlas] ${text.title}`, err);
}

function hideOverlay() {
  overlay.classList.add('done');
  overlay.setAttribute('aria-hidden', 'true');
}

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
  let theatre: ReturnType<typeof createTheatre> | undefined;
  try {
    viewer = createViewer(canvas, reducedMotion,
      (now) => theatre ? theatre.tick(now) : (modelMotion?.advance(now) ?? false),
      () => theatre?.positionCallouts(),
    );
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

    // The semantic range tracks the target immediately; only the painted thumb and layers ease.
    const slider: Slider = createSlider(peelEl, (value) => ctrl.userSlider(value), getState().slider);
    function glideSlider(to: number) {
      setState({ slider: to });
    }

    const facingRequests = createLatest();
    const cancelFacing = () => { facingRequests.begin(); };
    v.controls.addEventListener('start', cancelFacing);
    cleanups.push(() => v.controls.removeEventListener('start', cancelFacing));

    // --- 全身: back to the opening whole-body view (also the `0` key) ----------------------
    const homeBtn = document.createElement('button');
    homeBtn.type = 'button';
    homeBtn.className = 'text-btn peel-home';
    homeBtn.textContent = '全身';
    homeBtn.title = '回到全身（0）';
    homeBtn.setAttribute('aria-label', '回到全身視角');
    const goHome = () => {
      cancelFacing();
      v.home(bodyBox);
    };
    homeBtn.addEventListener('click', goHome);
    peelEl.prepend(homeBtn); // shown left of the slider: first in tab order too
    const onHomeKey = (e: KeyboardEvent) => {
      if (theatre) return;
      if (e.key !== '0' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return; // ⌘0 is the browser's zoom reset
      if (isTypingTarget(e.target as HTMLElement | null)) return;
      e.preventDefault();
      goHome();
    };
    window.addEventListener('keydown', onHomeKey);
    cleanups.push(() => window.removeEventListener('keydown', onHomeKey));

    // --- selection ------------------------------------------------------------------------
    /**
     * A search or list pick turns the camera to the side the muscle is seen from: the picker's own
     * id pass, at the slider position the pick glides to, from the current view and from the turns
     * turnsFor allows (both sides: front or back only); chooseAzimuth decides. A click needs none.
     */
    async function focusFacing(keys: string[], isCurrent: () => boolean) {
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
      const seen = await picker.countVisible(keys, { ...getState(), selected: keys, solo: false }, eyes, aim).catch(() => null);
      if (disposed || !isCurrent()) return;
      v.focusOn(box, { azimuth: seen && chooseAzimuth(offset.theta, turns, seen) });
    }

    const ctrl = createController({
      getState,
      setState,
      ...catalogLookups(catalog), // revealOf: a floor muscle glides to where it is uncovered, not to 1
      glideSlider,
      focus(keys, face) {
        if (theatre) return;
        const isCurrent = facingRequests.begin();
        if (face) void focusFacing(keys, isCurrent);
        else v.focusOn(boundsOf(keys));
      },
      clearFocus() {
        cancelFacing();
        if (!theatre) v.clearFocus();
      },
    });

    const tooltip = createTooltip(uiMotion);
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
    }, () => !theatre?.playing);

    const card: Card = createCard(cardEl, catalog, uiMotion, {
      solo: (on) => ctrl.setSolo(on),
      close: () => ctrl.deselect(),
    });
    cleanups.push(createSearch(searchEl, catalog, uiMotion, (id) => ctrl.selectMuscle(id)));
    const notice = createNotice(noticeEl, uiMotion);
    cleanups.push(() => notice.dispose());
    const sheet = createSheet(sheetEl, sheetBar, uiMotion);
    cleanups.push(() => sheet.dispose());

    // --- highlight ("heat map") --------------------------------------------------------------
    /** Drops `?highlight=` and the `#h=` link entry, so a reload does not bring the highlight back. */
    function dropUrlParam() {
      const url = new URL(window.location.href);
      const hash = dropLinkEntry(url.hash);
      if (!url.searchParams.has('highlight') && !url.searchParams.has('demo') && hash === url.hash) return;
      url.searchParams.delete('highlight');
      url.searchParams.delete('demo');
      url.hash = hash;
      window.history.replaceState(window.history.state, '', url);
    }
    const highlightRequests = createLatest();
    let request: AbortController | undefined;
    cleanups.push(() => request?.abort());
    let heatCue: { schedule: ReadonlyMap<string, number>; start: number; intensities: Map<string, number> } | null = null;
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
        heatCue = null;
        // Only an active highlight is cleared: never drop a normal selection or move the camera.
        ctrl.clearHeat();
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
      const schedule = heatSchedule(rows);
      const start = performance.now();
      heatCue = { schedule, start, intensities: resolved.intensities };
      heatList.set({ title: file.title ?? '亮起的肌肉', rows, note, schedule, start });
      heatSummary = { title: file.title ?? '亮起的肌肉', count: rows.length };
      ctrl.setHeat(resolved.intensities);
      return { lit: resolved.intensities.size, unknown: [...resolved.unknown] };
    }
    const heatList = createHeatList(heatEl, uiMotion, {
      pick(row) {
        ctrl.selectRow(row);
        card.focus(); // keyboard users land in the card they just opened
      },
      clear: () => applyHighlight(null),
    });

    const demos = document.createElement('details');
    demos.className = 'analysis-demos surface';
    demos.innerHTML = '<summary>看示範分析</summary><a href="?demo=stohr">抱石</a><a href="?demo=toprope">上方確保</a>';
    const watch = document.createElement('button');
    watch.type = 'button';
    watch.className = 'analysis-watch analysis-btn surface';
    watch.textContent = '觀看逐段分析';
    watch.hidden = true;
    document.body.append(demos, watch);
    cleanups.push(() => { demos.remove(); watch.remove(); });
    let offered: { file: HighlightFile; demo: boolean } | null = null;
    let restore: Pick<VisualState, 'slider' | 'heat'> | null = null;

    function closeTheatre(explore = false) {
      if (!theatre) return;
      theatre.dispose();
      theatre = undefined;
      if (restore) setState({ ...restore, selected: [], solo: false, hovered: null });
      restore = null;
      if (explore) {
        v.home(bodyBox);
        watch.focus({ preventScroll: true });
      }
    }
    cleanups.push(() => closeTheatre());

    function openTheatre() {
      const file = offered?.file;
      if (!file?.timeline || theatre || !picker) return;
      cancelFacing();
      ctrl.deselect();
      demos.open = false;
      const { slider: before, heat } = getState();
      restore = { slider: before, heat };
      theatre = createTheatre({
        file: { ...file, timeline: file.timeline },
        demo: offered?.demo ? { base: import.meta.env.BASE_URL, video: file.video, provenance: file.provenance } : undefined,
        viewer: v, catalog, picker, sheet: sheetEl, modelBox: bodyBox, boundsOf, reduced: reducedMotion,
        explore: () => closeTheatre(true),
        resume: () => ctrl.deselect(),
        notice: (message) => notice.show(message),
        showCue(frame, changed) {
          if (changed) {
            const s = getState();
            if (s.heat !== frame.cue.heat) {
              if (s.selected.length) ctrl.deselect();
              setState({ slider: 0, heat: frame.cue.heat });
            }
            if (frame.cue.act === 'result') sheet.open();
          }
          modelMotion?.seek(getState(), frame, reducedMotion.matches);
        },
      });
      syncPanels(getState());
      theatre.focus();
    }
    watch.addEventListener('click', openTheatre);

    function applyHighlight(file: HighlightFile | null, demo = false): HighlightResult {
      closeTheatre();
      const result = setHighlight(file);
      const entry = theatreEntry(file, demo, result.lit);
      offered = file && entry !== 'none' ? { file, demo } : null;
      watch.hidden = !offered;
      if (entry === 'open') openTheatre(); // otherwise the watch button opts in
      return result;
    }

    async function loadHighlightParam(name: string, demo: boolean) {
      if (!(demo ? isDemoName(name) : isValidHighlightName(name))) {
        notice.show(demo ? '示範檔名只能包含小寫英文字母、數字與連字號（-）' : '亮起檔名只能包含英文字母、數字、連字號（-）與底線（_）');
        return;
      }
      request?.abort();
      const active = new AbortController();
      request = active;
      // A highlight() call made while this fetch is in flight wins over the late result.
      await highlightRequests.run(
        async () => {
          try {
            const folder = demo ? 'demo' : 'highlights';
            const res = await fetch(`${import.meta.env.BASE_URL}${folder}/${name}.json`, {
              cache: 'no-store', signal: active.signal, ...(demo ? { redirect: 'error' } : {}),
            });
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
            applyHighlight(file, demo);
            if (demo && !file.timeline) notice.show('示範分析缺少可播放的時間軸');
            else if (demo && !file.video) notice.show('示範分析缺少可播放的影片');
          } catch (err) {
            notice.show(err instanceof Error ? err.message : String(err));
          }
        },
      );
    }

    /** Lights the analysis in the address bar's `#h=` entry; it stays there, so a reload shows it again. */
    async function loadHighlightFragment() {
      request?.abort();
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
          else if (got.file) applyHighlight(got.file);
        },
      );
    }
    const loadFromAddress = () => {
      const source = pickHighlightSource(window.location.search, window.location.hash);
      const params = new URLSearchParams(window.location.search);
      const demo = params.get('demo');
      if (source === 'fragment') void loadHighlightFragment();
      else if (demo !== null) void loadHighlightParam(demo, true);
      else if (source === 'param') void loadHighlightParam(params.get('highlight')!, false);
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
        request?.abort();
        if (file === null) return applyHighlight(null);
        let valid: HighlightFile;
        try {
          valid = validateHighlight(file);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          notice.show(msg);
          console.warn('[atlas] highlight rejected:', msg);
          return { lit: 0, unknown: [] };
        }
        const result = applyHighlight(valid);
        if (result.lit) dropUrlParam(); // the old ?highlight= file is no longer what is shown
        return result;
      },
    };

    // Precompile the shared opaque/blended muscle shader, depth pre-pass and pick pass.
    modelMotion = createModelMotion(m, catalog, getState());
    await v.renderer.compileAsync(v.scene, v.camera);
    if (disposed) return; // a hot reload tore everything down during compilation
    picker.warmUp();
    v.renderer.render(v.scene, v.camera); // upload visible geometry while the canvas is still hidden

    let shownSolo: boolean | null = null;
    let shownList = false;
    let shownCard = false;
    const syncPanels = (s: VisualState) => {
      const hasCard = s.selected.length > 0;
      const list = !theatre && !!s.heat && !hasCard;
      const moveFocus = list && !shownList && cardEl.contains(document.activeElement);
      const update = () => {
        card.setReturn(!!s.heat && !theatre);
        card.show(s.selected); // no-op unless the selection changed
        if (s.solo !== shownSolo) card.setSolo((shownSolo = s.solo));
        if (list !== shownList) heatList.setOpen((shownList = list));
        shownCard = hasCard;
        const muscle = hasCard ? catalog.byId(parseKey(s.selected[0]!).id) : undefined;
        const showResult = !!theatre?.isResult && !hasCard;
        theatre?.showResult(showResult);
        sheet.set(showResult ? '分析結果' : sheetLabel({ muscle: muscle ? displayName(muscle) : null, heat: list ? heatSummary : null }));
      };
      if (hasCard !== shownCard || list !== shownList) sheet.resize(update);
      else update();
      if (moveFocus) heatList.focusRow();
    };
    const onMotionPreference = () => {
      if (reducedMotion.matches) modelMotion?.finish();
      v.requestRender();
    };
    reducedMotion.addEventListener('change', onMotionPreference);
    cleanups.push(() => reducedMotion.removeEventListener('change', onMotionPreference));
    let pickState: VisualState = { ...getState(), selected: [...getState().selected] };
    cleanups.push(
      subscribe((s) => {
        const heatChanged = pickState.heat !== s.heat;
        const cue = heatChanged && heatCue?.intensities === s.heat ? heatCue : null;
        if (theatre) theatre.refresh();
        else modelMotion?.retarget(s, cue?.start ?? performance.now(), reducedMotion.matches, cue?.schedule);
        v.requestRender();
        if (pickState.slider !== s.slider) slider.set(s.slider);
        syncPanels(s);
        if (hoverNeedsRecheck(pickState, s)) {
          pickState = { ...s, selected: [...s.selected] };
          if (heatChanged && !theatre) picker?.refreshHover();
          else picker?.recheckHover();
        }
      }),
    );
    syncPanels(getState());

    uiEls.forEach((e) => (e.hidden = false));
    v.intro();
    canvas.classList.add('is-ready');
    hideOverlay();

    Object.assign(window, { muscleAtlas: api });
    cleanups.push(() => Reflect.deleteProperty(window, 'muscleAtlas'));
    window.dispatchEvent(new Event('muscleatlas:ready'));
    loadFromAddress();
    window.addEventListener('hashchange', onHashChange);
    cleanups.push(() => window.removeEventListener('hashchange', onHashChange));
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
  fresh.classList.remove('is-ready');
  canvas.replaceWith(fresh);
  picker = null;
  model = null;
  viewer = null;
  modelMotion = undefined;
}

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(teardown);
}

void start();
