import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { isSide, makeKey, parseKey, SIDES } from '../data/keys.ts';
import type { HighlightFile, HighlightVideo } from '../logic/highlight.ts';
import { clamp01 } from '../logic/clamp.ts';
import { displayName, sideLabel } from '../logic/names.ts';
import { easeOut, FAST_MS, MOVE_MS, progress } from '../logic/motion.ts';
import {
  cameraBias, loadAt, loadCrossing, placeCallouts, prepareTimeline, READ_SECONDS, stateAt,
  type CalloutPoint, type Playhead, type TheatreTimeline,
} from '../logic/theatre.ts';
import { theatreFacing } from '../scene/facing.ts';
import { heatColor } from '../scene/apply.ts';
import { bodyScan } from '../scene/look.ts';
import type { Picker } from '../scene/picking.ts';
import type { CameraPose, Viewer } from '../scene/viewer.ts';
import { heatRows } from './heat-view.ts';
import { createTheatreMedia } from './theatre-media.ts';

const template = `
<header class="analysis-header">
  <ol aria-label="分析進度">
    <li>讀取</li><li>辨識</li><li>結果</li>
  </ol>
  <strong class="analysis-disclaimer">依畫面推估，不是量測</strong>
  <details class="analysis-sources" hidden><summary class="analysis-btn">來源</summary></details>
  <button type="button" class="analysis-btn analysis-explore" aria-label="離開分析，開始自由探索">自由探索</button>
</header>
<div class="analysis-top">
<section class="analysis-media" aria-label="攀岩影片">
  <div class="analysis-screen">
    <video muted playsinline preload="auto" aria-label="攀岩影片"></video>
    <div class="analysis-drop">
      <button type="button" class="analysis-btn" aria-label="加入本機影片同步播放">加入影片同步播放</button>
      <span>也可拖入影片</span>
      <input hidden type="file" accept="video/*" aria-label="選擇本機影片">
    </div>
    <div class="analysis-scan" aria-hidden="true"></div>
    <span class="analysis-counter" aria-hidden="true"></span>
  </div>
  <div class="analysis-caption" role="status" aria-live="polite" aria-atomic="true"><strong></strong><span></span></div>
  <div class="analysis-origin" hidden><span class="analysis-provenance" hidden></span><span class="analysis-credit" hidden></span></div>
</section>
<aside class="analysis-load" aria-label="累積負荷" hidden>
  <h2>累積負荷</h2>
  <div class="analysis-load-scroll"><ul aria-label="累積負荷最高的肌肉"></ul></div>
</aside>
</div>
<div class="analysis-stage">
  <div class="analysis-callouts" aria-label="目前辨識的肌肉"></div>
</div>
<div class="analysis-dock" aria-label="分析時間軸">
  <div class="analysis-transport">
    <button type="button" class="analysis-btn analysis-play" aria-label="暫停">暫停</button>
    <div class="analysis-position"><span class="analysis-time"></span><span class="analysis-current-label" hidden></span></div>
    <button type="button" class="analysis-btn analysis-skip" aria-label="跳過讀取畫面">跳過讀取</button>
    <label class="analysis-speed"><select aria-label="播放速度">
      <option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option>
    </select></label>
  </div>
  <div class="analysis-rail">
    <div class="analysis-strip" aria-hidden="true"></div>
    <div class="analysis-segments" aria-hidden="true"></div>
    <div class="analysis-needle" aria-hidden="true"></div>
    <input type="range" min="0" step="any" aria-label="分析播放進度">
  </div>
</div>`;

/** Where demo provenance would be, for an analysis that is not one of this site's demos. */
const UNVERIFIED = '此分析來自分享連結或檔案，內容未經本站查證';

interface TheatreOptions {
  file: HighlightFile & { timeline: NonNullable<HighlightFile['timeline']> };
  demo?: { video?: HighlightVideo; provenance?: string; base: string };
  catalog: Catalog;
  viewer: Viewer;
  picker: Picker;
  modelBox: THREE.Box3;
  boundsOf(keys: string[]): THREE.Box3;
  sheet: HTMLElement;
  reduced: MediaQueryList;
  showCue(frame: Playhead, changed: boolean, peak: number, inspected: string | null): void;
  resume(): void;
  explore(): void;
  notice(text: string): void;
}

function button(root: ParentNode, name: string) {
  return root.querySelector<HTMLButtonElement>(name)!;
}

const clockLabel = (t: number) => {
  const s = Math.floor(t);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function keyName(key: string, catalog: Catalog): string | undefined {
  if (key.startsWith('group:')) return catalog.groups.find((g) => g.id === key.slice(6))?.nameZh;
  const { id, side } = parseKey(key);
  const muscle = catalog.byId(id);
  if (!muscle || (side !== null && (!isSide(side) || !muscle.meshes[side]))) return;
  const label = isSide(side) ? sideLabel([side]) : null;
  return label ? `${displayName(muscle)} · ${label}` : displayName(muscle);
}

function resultContent(file: HighlightFile, catalog: Catalog) {
  const root = document.createElement('aside');
  root.className = 'analysis-result';
  root.setAttribute('aria-label', '分析結果');
  root.hidden = true;
  const heading = document.createElement('h2');
  heading.textContent = file.title || '分析結果';
  root.append(heading);
  if (file.summary) {
    const summary = document.createElement('p');
    summary.textContent = file.summary;
    root.append(summary);
  }
  if (file.confidence) {
    const confidence = document.createElement('p');
    confidence.className = 'analysis-confidence';
    confidence.textContent = `把握度 ${file.confidence.level} · ${file.confidence.reason}`;
    root.append(confidence);
  }
  const priorities = document.createElement('ol');
  for (const priority of file.priorities ?? []) {
    const name = keyName(priority.key, catalog);
    if (!name) continue;
    const li = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = name;
    li.append(title, document.createTextNode(` ${priority.reason}`));
    priorities.append(li);
  }
  if (priorities.children.length) {
    const title = document.createElement('h3');
    title.textContent = '建議先放鬆';
    const section = document.createElement('section');
    section.append(title, priorities);
    root.append(section);
  }
  return root;
}

function loadPanel(
  panel: HTMLElement, timeline: TheatreTimeline, catalog: Catalog, peak: number, reduced: MediaQueryList,
  listener: AddEventListenerOptions, invalidate: () => void,
) {
  const list = panel.querySelector('ul')!;
  let over: HTMLElement | null = null;
  let focused: HTMLElement | null = null;
  const bars = timeline.loadKeys.map((key) => {
    const { id, side } = parseKey(key);
    const name = displayName(catalog.byId(id)!);
    const where = side === 'L' ? '左側' : side === 'R' ? '右側' : '正中';
    const li = document.createElement('li');
    const control = document.createElement('button');
    control.type = 'button';
    control.setAttribute('aria-label', `查看${name}，${where}`);
    control.title = `${name} · ${where}`;
    const label = document.createElement('strong');
    label.textContent = name;
    const tag = document.createElement('small');
    tag.textContent = where;
    const meter = document.createElement('meter');
    meter.max = peak;
    meter.setAttribute('aria-hidden', 'true');
    control.append(label, tag, meter);
    li.dataset.key = key;
    li.append(control);
    li.hidden = true;
    list.append(li);
    control.addEventListener('pointerenter', () => { over = li; invalidate(); }, listener);
    control.addEventListener('pointerleave', () => { if (over === li) over = null; invalidate(); }, listener);
    control.addEventListener('focus', () => { focused = li; invalidate(); }, listener);
    control.addEventListener('blur', () => { if (focused === li) focused = null; invalidate(); }, listener);
    control.addEventListener('click', () => control.focus({ preventScroll: true }), listener);
    return { key, li, meter, amount: 0, before: 0, position: -1, alpha: -1, color: -1 };
  });
  const top = new Int32Array(5);
  const previousTop = new Int32Array(top.length);
  const past = stateAt(timeline, 0);
  const color = new THREE.Color();
  const insert = (ranks: Int32Array, i: number, amount: number, field: 'amount' | 'before') => {
    if (amount <= 0) return;
    for (let j = 0; j < ranks.length; j++) {
      const index = ranks[j]!;
      if (index !== -1 && bars[index]![field] >= amount) continue;
      ranks.copyWithin(j + 1, j, ranks.length - 1);
      ranks[j] = i;
      break;
    }
  };
  return {
    get inspected() {
      return (over && !over.hidden ? over.dataset.key : focused && !focused.hidden ? focused.dataset.key : null) ?? null;
    },
    render(frame: Playhead) {
      const instant = reduced.matches;
      stateAt(timeline, frame.time - MOVE_MS / 1000, past);
      top.fill(-1);
      previousTop.fill(-1);
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i]!;
        bar.amount = loadAt(frame.cue, bar.key, frame.elapsed);
        bar.before = loadAt(past.cue, bar.key, past.elapsed);
        insert(top, i, bar.amount, 'amount');
        if (!instant) insert(previousTop, i, bar.before, 'before');
      }
      panel.hidden = top[0] === -1 || frame.cue.act === 'result';
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i]!;
        const rank = top.indexOf(i);
        const previousRank = previousTop.indexOf(i);
        if (rank < 0 && previousRank < 0) {
          if (!bar.li.hidden) bar.li.hidden = true;
          continue;
        }
        // Keep both rows around a cutoff during the crossing. The leaving row slides and
        // fades beyond the last slot instead of being replaced at the instant ranks change.
        let position = Math.max(0, rank);
        if (bar.before > 0 && !instant) {
          for (let j = 0; j < bars.length; j++) {
            if (j === i) continue;
            const other = bars[j]!;
            const next = other.amount - bar.amount;
            if (rank < 0 && (next > 0 || (next === 0 && j < i))) position++;
            if (other.before > 0 && other.amount > 0) position += loadCrossing(other.before - bar.before, next, j < i);
          }
        }
        position = Math.max(0, Math.min(top.length, position));
        const alpha = clamp01(top.length - position);
        const hidden = alpha === 0;
        if (bar.li.hidden !== hidden) bar.li.hidden = hidden;
        if (hidden) continue;
        if (bar.position !== position) {
          bar.position = position;
          bar.li.style.setProperty('--load-position', `${position * 100}%`);
        }
        if (bar.alpha !== alpha) {
          bar.alpha = alpha;
          bar.li.style.opacity = String(alpha);
        }
        bar.meter.value = bar.amount;
        const colorStep = Math.round(clamp01(bar.amount / peak) * 255);
        if (bar.color !== colorStep) {
          bar.color = colorStep;
          bar.meter.style.setProperty('--load-heat', `#${heatColor(colorStep / 255, color).getHexString()}`);
        }
      }
    },
  };
}

export function createTheatre(d: TheatreOptions) {
  const { file, catalog, viewer, reduced } = d;
  const phone = window.matchMedia('(max-width: 480px)');
  const timeline = prepareTimeline(file, file.timeline, catalog);
  const resultStart = READ_SECONDS + timeline.duration;
  let peak = 0;
  for (const amount of timeline.cues[timeline.cues.length - 1]!.load.values()) peak = Math.max(peak, amount);
  peak ||= 1;

  const events = new AbortController();
  const listener = { signal: events.signal };
  const root = document.createElement('section');
  root.className = 'analysis';
  root.setAttribute('aria-label', '逐段攀岩分析');
  root.innerHTML = template; // Static UI. File content is only inserted as text.
  const stage = root.querySelector<HTMLElement>('.analysis-stage')!;
  const scan = root.querySelector<HTMLElement>('.analysis-scan')!;
  const progressItems = root.querySelectorAll('header li');
  const video = root.querySelector('video')!;
  video.muted = true;
  video.defaultMuted = true;
  const screen = root.querySelector<HTMLElement>('.analysis-screen')!;
  const drop = root.querySelector<HTMLElement>('.analysis-drop')!;
  const input = drop.querySelector('input')!;
  const caption = root.querySelector<HTMLElement>('.analysis-caption')!;
  const captionTitle = caption.querySelector('strong')!;
  const captionNote = caption.querySelector('span')!;
  const counter = root.querySelector<HTMLElement>('.analysis-counter')!;
  const play = button(root, '.analysis-play');
  const skip = button(root, '.analysis-skip');
  const speed = root.querySelector('select')!;
  const timeText = root.querySelector<HTMLElement>('.analysis-time')!;
  const currentLabel = root.querySelector<HTMLElement>('.analysis-current-label')!;
  const rail = root.querySelector<HTMLElement>('.analysis-rail')!;
  const slider = rail.querySelector('input')!;
  slider.max = String(timeline.end);
  const strip = root.querySelector<HTMLElement>('.analysis-strip')!;
  const blocks = root.querySelector<HTMLElement>('.analysis-segments')!;
  const ticks = timeline.samples.map(() => {
    const tick = document.createElement('span');
    tick.className = 'analysis-tick';
    strip.append(tick);
    return tick;
  });
  const sampleSpacing = (READ_SECONDS * 1000) / ticks.length;
  const flights = new Float64Array(ticks.length).fill(-1);
  const ratio = (seconds: number) => `${seconds / timeline.end * 100}%`;
  for (const track of [strip, blocks]) {
    track.style.left = ratio(READ_SECONDS);
    track.style.width = ratio(timeline.duration);
  }
  let segmentNumber = 0;
  const segmentBlocks = timeline.cues.map((cue) => {
    if (!cue.segment) return null;
    const segment = document.createElement('div');
    segment.className = 'analysis-segment';
    segment.style.left = `${cue.segment.t0 / timeline.duration * 100}%`;
    segment.style.width = `${(cue.segment.t1 - cue.segment.t0) / timeline.duration * 100}%`;
    segment.title = cue.segment.label;
    const label = document.createElement('span');
    label.className = 'analysis-segment-label';
    label.textContent = cue.segment.label;
    const number = document.createElement('span');
    number.className = 'analysis-segment-number';
    number.textContent = String(++segmentNumber).padStart(2, '0');
    segment.append(label, number);
    blocks.append(segment);
    return segment;
  });
  const load = loadPanel(root.querySelector('.analysis-load')!, timeline, catalog, peak, reduced, listener, () => {
    dirtyLook = true;
    viewer.requestRender();
  });
  const result = resultContent(file, catalog);
  const resultParts = Array.from(result.children) as HTMLElement[];
  const provenance = root.querySelector<HTMLElement>('.analysis-provenance')!;
  if (d.demo?.provenance) {
    provenance.hidden = false;
    provenance.textContent = d.demo.provenance;
  } else if (!d.demo) {
    provenance.hidden = false;
    provenance.textContent = UNVERIFIED; // a fixed line: nothing from the file says where it came from
  }
  const credit = root.querySelector<HTMLElement>('.analysis-credit')!;
  if (d.demo?.video) {
    const { source, credit: text } = d.demo.video;
    credit.hidden = !text;
    if (source) {
      const link = document.createElement('a');
      link.href = source;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = text;
      credit.append(link);
    } else credit.textContent = text;
  }
  const origin = root.querySelector<HTMLElement>('.analysis-origin')!;
  origin.hidden = provenance.hidden && credit.hidden;
  if (!origin.hidden) {
    const sources = root.querySelector<HTMLDetailsElement>('.analysis-sources')!;
    sources.hidden = false;
    sources.append(origin.cloneNode(true));
  }

  const canvas = viewer.renderer.domElement;
  const normalMaxDistance = viewer.controls.maxDistance;
  const canvasNext = canvas.nextSibling;
  const sheetNext = d.sheet.nextSibling;
  const sheetContent = d.sheet.querySelector('.sheet-content')!;
  document.body.append(root);
  document.body.classList.add('analysis-open');
  stage.prepend(canvas);
  root.append(d.sheet);
  sheetContent.append(result);

  const home = viewer.theatrePose(d.modelBox);
  const height = d.modelBox.max.y - d.modelBox.min.y;
  const head = d.boundsOf(catalog.muscles.flatMap((muscle) => muscle.region === 'head' ?
    SIDES.filter((side) => muscle.meshes[side]?.length).map((side) => makeKey(muscle.id, side)) : []));
  if (!head.isEmpty()) head.max.y = d.modelBox.max.y;
  let lastShot: CameraPose | undefined;
  const shots = timeline.cues.map((cue) => {
    if (!cue.segment || !cue.heat.size) {
      const follow = cue.act === 'recognize' ? lastShot : undefined;
      const pose = follow ? viewer.theatrePose(d.modelBox, follow.orbit.theta) : home;
      return { pose, follow, rows: [], keys: [] };
    }
    const rows = heatRows({ intensities: cue.heat, unknown: [] }, catalog).slice(0, 3);
    const keys = rows.flatMap((row) => row.keys);
    const box = d.boundsOf(Array.from(cue.heat.keys()));
    const probeBox = d.boundsOf(keys);
    const bias = cameraBias(cue.heat);
    if (box.max.y >= d.modelBox.min.y + height * 0.55) box.union(head);
    lastShot = box.isEmpty() ? home : viewer.theatrePose(box, bias);
    return {
      pose: lastShot, rows, keys, probe: probeBox.isEmpty() ? undefined : viewer.theatrePose(probeBox, bias),
      anchors: rows.map((row) => {
        const anchor = new THREE.Vector3();
        const key = bias < 0 ? row.keys[row.keys.length - 1]! : row.keys[0]!;
        d.boundsOf([key]).getCenter(anchor);
        return anchor;
      }),
    };
  });
  let dirtyCamera = true;
  async function faceShots() {
    // Reuse the atlas's pick pass, one segment at a time, with a fixed front/back pair.
    for (let i = 0; i < shots.length; i++) {
      if (events.signal.aborted) break;
      const shot = shots[i]!;
      if (!shot.probe) continue;
      const front = shot.probe.orbit.theta;
      const back = Math.PI - front;
      const aim = shot.probe.target;
      const { radius, phi } = shot.probe.orbit;
      const eyes = [front, back].map((angle) => new THREE.Vector3().setFromSphericalCoords(radius, phi, angle).add(aim));
      const seen = await d.picker.countVisible(shot.keys, {
        heat: timeline.cues[i]!.heat, selected: [], hovered: null, solo: false, slider: 0,
      }, eyes, aim).catch(() => null);
      if (events.signal.aborted) break;
      const angle = seen ? theatreFacing(front, seen) : front;
      if (shot.pose.orbit.theta !== angle) {
        shot.pose.orbit.theta = angle;
        const now = shots[frame.index];
        const before = shots[frame.index - 1];
        if (now?.pose === shot.pose || now?.follow === shot.pose || before?.pose === shot.pose || before?.follow === shot.pose) {
          dirtyCamera = true;
          viewer.requestRender();
        }
      }
    }
  }

  const calloutRoot = root.querySelector<HTMLElement>('.analysis-callouts')!;
  const labels = Array.from({ length: 3 }, () => {
    const item = document.createElement('div');
    item.className = 'analysis-callout';
    const tag = document.createElement('div');
    tag.className = 'analysis-tag';
    const name = document.createElement('strong');
    const side = document.createElement('small');
    const meter = document.createElement('meter');
    meter.setAttribute('aria-hidden', 'true');
    tag.append(name, side, meter);
    const line = document.createElement('i');
    line.className = 'analysis-leader';
    tag.hidden = true;
    line.hidden = true;
    item.append(line, tag);
    calloutRoot.append(item);
    return { tag, name, side, meter, line };
  });
  const points: CalloutPoint[] = Array.from({ length: labels.length }, () => ({ x: 0, y: 0, left: 0, top: 0, visible: false }));
  const projected = new THREE.Vector3();
  let stageW = 0;
  let stageH = 0;
  let labelW = 0;
  let labelH = 48;
  function measureStage() {
    stageW = stage.clientWidth;
    stageH = stage.clientHeight;
    const compact = phone.matches;
    labelW = compact ? Math.min(104, Math.floor(stageW * 0.30)) : Math.min(138, Math.floor(stageW * 0.34));
    labelH = compact ? 24 : 48;
    calloutRoot.style.setProperty('--tag-w', `${labelW}px`);
    calloutRoot.style.setProperty('--tag-h', `${labelH}px`);
    dirtyCamera = true;
    viewer.requestRender();
  }
  const stageSize = new ResizeObserver(measureStage);
  stageSize.observe(stage);
  phone.addEventListener('change', measureStage, listener);

  let frame = stateAt(timeline, 0);
  let lastCue = -1;
  let lastTime = -1;
  let lastSecond = -1;
  let shownSamples = -1;
  let t = 0;
  let previousNow: number | null = null;
  let speedValue = 1;
  let playing = true;
  let playRequest = 0;
  let requestedMedia = false;
  let calledMedia = false;
  let dirtyLook = true;
  const media = createTheatreMedia(video, ticks, timeline.samples, viewer.requestRender, () => {
    requestedMedia = calledMedia = false;
    drop.hidden = false;
    screen.classList.remove('has-video');
    d.notice('無法播放這段影片，仍可查看逐段分析');
  });

  function setVideoRatio(width: number, height: number) {
    if (width > 0 && height > 0) screen.style.setProperty('--video-ratio', String(width / height));
  }
  function loadVideo(source: string | File) {
    playRequest++;
    requestedMedia = calledMedia = false;
    media.load(source);
    screen.classList.add('has-video');
    drop.hidden = true;
    syncMedia(true);
  }
  function loadLocal(file?: File) {
    if (!file) return;
    if (file.type && !file.type.startsWith('video/')) {
      d.notice('請選擇影片檔案');
      return;
    }
    screen.style.removeProperty('--video-ratio');
    loadVideo(file);
  }
  function canPlay() {
    return media.hasSource && t >= READ_SECONDS && t < resultStart &&
      (!Number.isFinite(video.duration) || t < READ_SECONDS + video.duration - 0.005);
  }

  function syncMedia(seek: boolean) {
    if (!media.hasSource) return;
    if (t < READ_SECONDS && playing) {
      if (calledMedia) video.pause();
      calledMedia = requestedMedia = false;
      media.scan();
      return;
    }
    if (seek) media.seek(Math.min(timeline.duration, Math.max(0, t - READ_SECONDS)), playing);
    if (!playing || !canPlay()) {
      if (calledMedia) video.pause();
      calledMedia = requestedMedia = false;
      return;
    }
    if (calledMedia) return;
    calledMedia = true;
    const request = ++playRequest;
    void video.play().then(() => {
      if (request === playRequest && !events.signal.aborted) {
        requestedMedia = true;
        viewer.requestRender();
      }
    }).catch((error: unknown) => {
      if (request === playRequest && !events.signal.aborted) {
        if (error instanceof DOMException && error.name === 'NotSupportedError') media.discard();
        else if (media.hasSource) {
          setPlaying(false);
          d.notice('點擊播放以繼續同步影片');
        }
      }
    });
  }

  function transport() {
    const text = playing ? '暫停' : t >= resultStart ? '重播' : '播放';
    play.textContent = text;
    play.setAttribute('aria-label', text);
    viewer.controls.enabled = !playing;
  }

  function setPlaying(on: boolean) {
    if (on && t >= resultStart) jump(0, false);
    playing = on;
    dirtyLook = true;
    previousNow = null;
    playRequest++;
    calledMedia = requestedMedia = false;
    if (!on) video.pause();
    else d.resume();
    syncMedia(true);
    transport();
    d.picker.refreshHover();
    viewer.requestRender();
  }

  function jump(time: number, resume: boolean) {
    t = Math.max(0, Math.min(timeline.end, time));
    dirtyCamera = true;
    if (playing !== resume) {
      setPlaying(resume);
    } else {
      previousNow = null;
      syncMedia(true);
      viewer.requestRender();
    }
  }

  function renderCue() {
    const { cue } = frame;
    root.dataset.act = cue.act;
    skip.hidden = cue.act !== 'read';
    const actIndex = cue.act === 'read' ? 0 : cue.act === 'recognize' ? 1 : 2;
    for (let i = 0; i < progressItems.length; i++) {
      if (i === actIndex) progressItems[i]!.setAttribute('aria-current', 'step');
      else progressItems[i]!.removeAttribute('aria-current');
    }
    captionTitle.textContent = cue.segment ? cue.segment.label || '辨識' :
      cue.act === 'read' ? '讀取' : cue.act === 'result' ? '分析完成' : '休息';
    captionNote.textContent = cue.segment?.note ?? (cue.act === 'recognize' ? '這段未標記攀爬動作' : '');
    currentLabel.textContent = cue.act === 'recognize' ? captionTitle.textContent : '';
    currentLabel.hidden = !currentLabel.textContent;
    const rows = shots[frame.index]!.rows;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const label = labels[i]!;
      label.name.textContent = row.title;
      label.tag.title = row.title;
      label.side.textContent = row.side ?? (row.keys.length === 2 ? '左右兩側' : '正中');
      label.side.dataset.short = row.side ?? (row.keys.length === 2 ? '雙' : '中');
      label.meter.value = row.intensity;
    }
  }

  function tick(now: number) {
    if (playing) {
      const rate = t >= READ_SECONDS && t < resultStart ? speedValue : 1;
      const step = previousNow === null ? 0 : (now - previousNow) * rate / 1000;
      previousNow = now;
      if (canPlay()) {
        if (requestedMedia && !media.seeking) {
          const mediaTime = Math.min(resultStart, READ_SECONDS + video.currentTime);
          if (video.ended) t = Math.min(resultStart, Math.max(t, mediaTime) + step);
          else t = Math.max(t, mediaTime);
        }
      } else if (t < READ_SECONDS && t + step >= READ_SECONDS) {
        t = READ_SECONDS;
        syncMedia(true);
      } else {
        t = Math.min(timeline.end, t + step);
      }
      if (t >= resultStart && calledMedia) {
        playRequest++;
        video.pause();
        syncMedia(true);
      }
      if (t >= timeline.end) setPlaying(false);
    }

    const moved = t !== lastTime;
    if (moved) {
      frame = stateAt(timeline, t, frame);
      lastTime = t;
      slider.valueAsNumber = t;
      rail.style.setProperty('--head', ratio(t));
      const second = Math.floor(frame.videoTime);
      if (second !== lastSecond || frame.index !== lastCue) {
        const time = `${clockLabel(frame.videoTime)} / ${clockLabel(timeline.duration)}`;
        if (timeText.textContent !== time) timeText.textContent = time;
        const label = frame.cue.segment?.label;
        slider.setAttribute('aria-valuetext', frame.cue.act === 'read' ? '讀取畫面' :
          frame.cue.act === 'result' ? '分析結果' : label ? `${time}，${label}` : time);
        lastSecond = second;
      }
      const count = frame.samplesShown;
      if (shownSamples !== count) {
        for (let i = 0; i < ticks.length; i++) ticks[i]!.classList.toggle('is-read', i < count);
        counter.textContent = `讀取畫面 ${count}/${ticks.length}`;
        shownSamples = count;
      }
    }

    const changed = lastCue !== frame.index;
    if (changed) {
      for (let i = 0; i < segmentBlocks.length; i++) {
        const block = segmentBlocks[i];
        if (!block) continue;
        block.classList.toggle('is-current', i === frame.index);
        block.classList.toggle('is-read', i < frame.index);
      }
      lastCue = frame.index;
      renderCue();
    }
    if (moved || dirtyLook) {
      load.render(frame);
      const reading = frame.cue.act === 'read' && !reduced.matches;
      for (let i = 0; i < ticks.length; i++) {
        const start = i * sampleSpacing;
        const duration = Math.min(MOVE_MS, READ_SECONDS * 1000 - start);
        const arrival = reading ? easeOut(clamp01((t * 1000 - start) / duration)) : Number(i < frame.samplesShown);
        if (arrival === flights[i]) continue;
        flights[i] = arrival;
        ticks[i]!.style.setProperty('--arrival', String(arrival));
      }
      if (reading) {
        scan.style.translate = `0 ${frame.read * 100}%`;
        bodyScan.value.set(d.modelBox.max.y - frame.read * height, height * 0.065, 0.46);
      } else bodyScan.value.z = 0;
      const captionMix = reduced.matches || frame.cue.act === 'read' ? 1 : easeOut(progress(frame.elapsed * 1000, 0, FAST_MS));
      caption.style.opacity = String(0.56 + 0.44 * captionMix);
      caption.style.translate = `0 ${(1 - captionMix) * 4}px`;
      d.showCue(frame, changed, peak, playing || frame.cue.act !== 'recognize' ? null : load.inspected);
      if (frame.cue.act === 'result') {
        for (let i = 0; i < resultParts.length; i++) {
          const mix = reduced.matches ? 1 : easeOut(progress(frame.elapsed * 1000, i * FAST_MS, MOVE_MS));
          resultParts[i]!.style.opacity = String(mix);
          resultParts[i]!.style.translate = `0 ${(1 - mix) * 8}px`;
        }
      }
      dirtyLook = false;
    }
    if (moved || dirtyCamera) {
      const from = shots[Math.max(0, frame.index - 1)]!;
      const to = shots[frame.index]!;
      if (from.follow) from.pose.orbit.theta = from.follow.orbit.theta;
      if (to.follow) to.pose.orbit.theta = to.follow.orbit.theta;
      const aspect = stageW && stageH ? stageW / stageH : viewer.camera.aspect;
      viewer.seekCamera(from.pose, to.pose, frame.elapsed * 1000, (frame.cue.end - frame.cue.start) * 1000, aspect);
      dirtyCamera = false;
    }
    return playing;
  }

  function positionCallouts() {
    const shot = shots[frame.index]!;
    const count = phone.matches ? Math.min(2, shot.rows.length) : shot.rows.length;
    for (let i = 0; i < count; i++) {
      projected.copy(shot.anchors![i]!).project(viewer.camera);
      points[i]!.x = Math.abs(projected.z) > 1 ? -1 : ((projected.x + 1) / 2) * stageW;
      points[i]!.y = ((1 - projected.y) / 2) * stageH;
    }
    placeCallouts(points, count, stageW, stageH, labelW, labelH);
    for (let i = 0; i < labels.length; i++) {
      const { tag, line } = labels[i]!;
      const p = points[i]!;
      const visible = i < count && p.visible;
      tag.hidden = line.hidden = !visible;
      if (!visible) continue;
      const x = p.left < stageW / 2 ? p.left + labelW : p.left;
      const y = p.top + labelH / 2;
      tag.style.translate = `${p.left}px ${p.top}px`;
      line.style.translate = `${p.x}px ${p.y}px`;
      line.style.rotate = `${Math.atan2(y - p.y, x - p.x)}rad`;
      line.style.width = `${Math.hypot(x - p.x, y - p.y)}px`;
    }
  }

  button(root, '.analysis-explore').addEventListener('click', d.explore, listener);
  play.addEventListener('click', () => setPlaying(!playing), listener);
  skip.addEventListener('click', () => {
    const resume = playing;
    jump(READ_SECONDS, resume);
    play.focus();
  }, listener);
  slider.addEventListener('input', () => jump(slider.valueAsNumber, false), listener);
  speed.addEventListener('change', () => {
    speedValue = Number(speed.value);
    video.playbackRate = speedValue;
  }, listener);
  button(drop, 'button').addEventListener('click', () => input.click(), listener);
  input.addEventListener('change', () => {
    loadLocal(input.files?.[0]);
    input.value = '';
  }, listener);
  screen.addEventListener('dragover', (event) => {
    if (!d.demo?.video) event.preventDefault();
  }, listener);
  screen.addEventListener('drop', (event) => {
    if (d.demo?.video) return;
    event.preventDefault();
    loadLocal(event.dataTransfer?.files[0]);
  }, listener);
  video.addEventListener('loadedmetadata', () => {
    setVideoRatio(video.videoWidth, video.videoHeight);
    video.playbackRate = speedValue;
  }, listener);
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('select, input:not([type="range"]), textarea, [contenteditable]')) return;
    switch (event.key) {
      case ' ':
        if (target instanceof HTMLElement && target.matches('button, a, summary')) return;
        setPlaying(!playing);
        break;
      case 'ArrowLeft': jump(t - 0.5, false); break;
      case 'ArrowRight': jump(t + 0.5, false); break;
      case 'Home': jump(0, false); break;
      case 'End': jump(timeline.end, false); break;
      default: return;
    }
    event.preventDefault();
  }, listener);
  reduced.addEventListener('change', () => {
    dirtyCamera = dirtyLook = true;
    viewer.requestRender();
  }, listener);

  if (d.demo?.video) {
    const v = d.demo.video;
    setVideoRatio(v.width, v.height);
    loadVideo(`${d.demo.base}demo/${v.file}`);
  }
  transport();
  viewer.requestRender();
  void faceShots();

  return {
    get playing() { return playing; },
    get isResult() { return frame.cue.act === 'result'; },
    tick,
    positionCallouts,
    refresh() {
      dirtyLook = true;
      viewer.requestRender();
    },
    showResult(on: boolean) { result.hidden = !on; },
    focus() { play.focus({ preventScroll: true }); },
    dispose() {
      events.abort();
      playRequest++;
      media.dispose();
      stageSize.disconnect();
      viewer.controls.enabled = true;
      viewer.controls.maxDistance = normalMaxDistance;
      bodyScan.value.z = 0;
      result.remove();
      document.body.insertBefore(d.sheet, sheetNext);
      document.body.insertBefore(canvas, canvasNext);
      root.remove();
      document.body.classList.remove('analysis-open');
    },
  };
}
