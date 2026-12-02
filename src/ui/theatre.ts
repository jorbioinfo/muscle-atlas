import * as THREE from 'three';
import type { Catalog } from '../data/types.ts';
import { isSide, makeKey, parseKey, SIDES } from '../data/keys.ts';
import type { HighlightFile, HighlightVideo } from '../logic/highlight.ts';
import { clamp01 } from '../logic/clamp.ts';
import { displayName, sideLabel } from '../logic/names.ts';
import { easeOut, FAST_MS, MOVE_MS, progress } from '../logic/motion.ts';
import {
  adjacentBeat, cameraBias, composeTimeline, placeCallouts, prepareTimeline, rebasePlayhead, READ_SECONDS, sampleTimes, stateAt,
  type CalloutPoint, type Playhead,
} from '../logic/theatre.ts';
import { theatreFacing } from '../scene/facing.ts';
import { bodyScan } from '../scene/look.ts';
import type { Picker } from '../scene/picking.ts';
import type { Viewer } from '../scene/viewer.ts';
import { heatRows, type HeatRow } from './heat-view.ts';
import { createTheatreMedia } from './theatre-media.ts';

const template = `
<header class="analysis-header">
  <ol aria-label="分析進度">
    <li>讀取</li><li>辨識</li><li>結果</li>
  </ol>
  <strong class="analysis-disclaimer">依畫面推估，不是量測</strong>
  <details class="analysis-sources" hidden>
    <summary class="analysis-btn">來源</summary>
    <div class="analysis-origin"><span class="analysis-provenance" hidden></span><span class="analysis-credit" hidden></span></div>
  </details>
  <button type="button" class="analysis-btn analysis-explore" aria-label="離開分析，開始自由探索">自由探索</button>
</header>
<div class="analysis-deck"><div class="analysis-layout">
<section class="analysis-media" aria-label="攀岩影片">
  <div class="analysis-picture">
    <div class="analysis-screen">
      <video muted playsinline preload="auto" aria-label="攀岩影片"></video>
      <div class="analysis-drop">
        <strong></strong>
        <button type="button" class="analysis-btn" aria-label="加入本機影片同步播放">加入影片同步播放</button>
        <input hidden type="file" accept="video/*" aria-label="選擇本機影片">
      </div>
      <div class="analysis-scan" aria-hidden="true"></div>
      <span class="analysis-counter" aria-hidden="true"></span>
      <span class="analysis-freeze" aria-hidden="true"></span>
    </div>
  </div>
  <div class="analysis-caption" role="status" aria-live="polite" aria-atomic="true" hidden><strong></strong><span></span></div>
</section>
<div class="analysis-stage">
  <div class="analysis-callouts" aria-label="目前辨識的肌肉"></div>
</div>
<aside class="analysis-scores" aria-label="本段肌肉信心" hidden></aside>
</div></div>
<div class="analysis-dock" aria-label="分析時間軸">
  <div class="analysis-transport">
    <button type="button" class="analysis-btn analysis-play" aria-label="暫停">暫停</button>
    <div class="analysis-position"><span class="analysis-time"></span><span class="analysis-current-label" hidden></span></div>
    <button type="button" class="analysis-btn analysis-skip" aria-label="跳過讀取畫面">跳過讀取</button>
    <button type="button" class="analysis-btn analysis-scores-toggle" aria-expanded="false" hidden>信心</button>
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
  showCue(frame: Playhead, changed: boolean): void;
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

function freezeLabel(t: number) {
  const tenths = Math.round(t * 10);
  return `定格 ${clockLabel(tenths / 10)}.${tenths % 10}`;
}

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

const scoreText = (row: HeatRow) => `信心 ${Math.round(row.intensity * 100)}%`;
const rowSide = (row: HeatRow) => row.side ?? (row.keys.length === 2 ? '雙側' : '正中');

function confidenceList(rows: readonly HeatRow[]) {
  const list = document.createElement('ul');
  list.className = 'analysis-confidence-list';
  for (const row of rows) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = `${row.title}・${rowSide(row)}`;
    const score = document.createElement('strong');
    score.textContent = scoreText(row);
    item.append(name, score);
    list.append(item);
  }
  return list;
}

export function createTheatre(d: TheatreOptions) {
  const { file, catalog, viewer, reduced } = d;
  const phone = window.matchMedia('(max-width: 480px)');
  const analysis = prepareTimeline(file, file.timeline, catalog);
  let clipDuration = d.demo?.video ? analysis.duration : null;
  let timeline = composeTimeline(analysis, clipDuration);
  const samples = sampleTimes(analysis.duration);
  const rowsFor = (heat: Map<string, number>) => heatRows({ intensities: heat, unknown: [] }, catalog);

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
  const placeholder = drop.querySelector('strong')!;
  const input = drop.querySelector('input')!;
  const caption = root.querySelector<HTMLElement>('.analysis-caption')!;
  const captionTitle = caption.querySelector('strong')!;
  const captionNote = caption.querySelector('span')!;
  const freeze = root.querySelector<HTMLElement>('.analysis-freeze')!;
  const counter = root.querySelector<HTMLElement>('.analysis-counter')!;
  const play = button(root, '.analysis-play');
  const skip = button(root, '.analysis-skip');
  const speed = root.querySelector('select')!;
  const timeText = root.querySelector<HTMLElement>('.analysis-time')!;
  const currentLabel = root.querySelector<HTMLElement>('.analysis-current-label')!;
  const rail = root.querySelector<HTMLElement>('.analysis-rail')!;
  const slider = rail.querySelector('input')!;

  const strip = root.querySelector<HTMLElement>('.analysis-strip')!;
  const blocks = root.querySelector<HTMLElement>('.analysis-segments')!;
  const ticks = samples.map(() => {
    const tick = document.createElement('span');
    tick.className = 'analysis-tick';
    strip.append(tick);
    return tick;
  });
  const sampleSpacing = (READ_SECONDS * 1000) / ticks.length;
  const flights = new Float64Array(ticks.length).fill(-1);
  const ratio = (seconds: number) => `${seconds / timeline.end * 100}%`;
  const segmentBlocks = analysis.beats.map((beat) => {
    const block = document.createElement('div');
    block.className = 'analysis-segment';
    block.title = beat.segment.label;
    const label = document.createElement('span');
    label.className = 'analysis-segment-label';
    label.textContent = beat.segment.label;
    const number = document.createElement('span');
    number.className = 'analysis-segment-number';
    number.textContent = String(beat.number).padStart(2, '0');
    block.append(label, number);
    blocks.append(block);
    return block;
  });

  function paintTimeline() {
    slider.max = String(timeline.end);
    for (const { beat, start, freeze, end } of timeline.blocks) {
      const block = segmentBlocks[beat.number - 1]!;
      block.style.left = ratio(start);
      block.style.width = ratio(end - start);
      block.style.setProperty('--freeze', `${(freeze - start) / (end - start) * 100}%`);
    }
  }
  paintTimeline();

  const scores = root.querySelector<HTMLElement>('.analysis-scores')!;
  const scoresToggle = button(root, '.analysis-scores-toggle');
  function showScores(open: boolean) {
    scores.hidden = !open;
    scoresToggle.setAttribute('aria-expanded', String(open));
  }

  const result = resultContent(file, catalog);
  const finalScores = document.createElement('section');
  const finalHeading = document.createElement('h3');
  finalHeading.textContent = '肌肉使用信心';
  finalScores.append(finalHeading, confidenceList(rowsFor(analysis.result)));
  result.append(finalScores);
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
  root.querySelector<HTMLDetailsElement>('.analysis-sources')!.hidden = provenance.hidden && credit.hidden;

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
  const shots = analysis.beats.map((beat) => {
    const scores = rowsFor(beat.heat);
    const rows = scores.slice(0, 3);
    const keys = rows.flatMap((row) => row.keys);
    const box = d.boundsOf(Array.from(beat.heat.keys()));
    const probeBox = d.boundsOf(keys);
    const bias = cameraBias(beat.heat);
    if (box.max.y >= d.modelBox.min.y + height * 0.55) box.union(head);
    return {
      pose: box.isEmpty() ? home : viewer.theatrePose(box, bias),
      rows, scores, keys, probe: probeBox.isEmpty() ? undefined : viewer.theatrePose(probeBox, bias),
      anchors: rows.map((row) => {
        const key = bias < 0 ? row.keys[row.keys.length - 1]! : row.keys[0]!;
        return d.boundsOf([key]).getCenter(new THREE.Vector3());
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
        heat: analysis.beats[i]!.heat, selected: [], hovered: null, solo: false, slider: 0,
      }, eyes, aim).catch(() => null);
      if (events.signal.aborted) break;
      const angle = seen ? theatreFacing(front, seen) : front;
      if (shot.pose.orbit.theta !== angle) {
        shot.pose.orbit.theta = angle;
        dirtyCamera = true;
        viewer.requestRender();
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
    const score = document.createElement('span');
    score.className = 'analysis-score';
    tag.append(name, score);
    const line = document.createElement('i');
    line.className = 'analysis-leader';
    tag.hidden = true;
    line.hidden = true;
    item.append(line, tag);
    calloutRoot.append(item);
    return { tag, name, score, line };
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
    labelW = compact ? Math.min(122, Math.floor(stageW * 0.33)) : Math.min(155, Math.floor(stageW * 0.34));
    labelH = compact ? 34 : 48;
    calloutRoot.style.setProperty('--tag-w', `${labelW}px`);
    calloutRoot.style.setProperty('--tag-h', `${labelH}px`);
    dirtyCamera = true;
    viewer.requestRender();
  }
  const stageSize = new ResizeObserver(measureStage);
  stageSize.observe(stage);
  phone.addEventListener('change', measureStage, listener);

  const frame = stateAt(timeline, 0);
  let shownCue: Playhead['cue'] | null = null;
  let shownBeat = -1;
  let lastTime = -1;
  let lastSplit = -1;
  let lastFreezeMark = 0;
  let lastSecond = -1;
  let shownSamples = -1;
  let t = 0;
  let previousNow: number | null = null;
  let speedValue = 1;
  let playing = true;
  let playRequest = 0;
  let wantsPlayback = false;
  let lastCorrection = -Infinity;
  let dirtyLook = true;
  let mediaDirty = true;
  let heatWasMoving = false;

  function setDuration(duration: number | null) {
    if (clipDuration === duration) return;
    clipDuration = duration;
    stateAt(timeline, t, frame);
    const next = composeTimeline(analysis, duration);
    t = rebasePlayhead(frame, next);
    timeline = next;
    stateAt(timeline, t, frame);
    paintTimeline();
    lastTime = -1;
    lastSecond = -1;
    previousNow = null;
    mediaDirty = true;
    viewer.requestRender();
  }
  const media = createTheatreMedia(video, ticks, samples, viewer.requestRender, () => {
    stopVideo();
    drop.hidden = false;
    screen.classList.remove('has-video');
    setDuration(null);
    d.notice('無法播放這段影片，仍可查看逐段推估');
  });

  function setVideoRatio(width: number, height: number) {
    if (width > 0 && height > 0) root.style.setProperty('--video-ratio', String(width / height));
  }

  function loadVideo(source: string | File) {
    stopVideo();
    media.load(source);
    screen.classList.add('has-video');
    drop.hidden = true;
    setDuration(analysis.duration);
    mediaDirty = true;
    viewer.requestRender();
  }
  function loadLocal(file?: File) {
    if (!file) return;
    if (file.type && !file.type.startsWith('video/')) {
      d.notice('請選擇影片檔案');
      return;
    }
    root.style.removeProperty('--video-ratio');
    loadVideo(file);
  }

  function stopVideo() {
    if (!wantsPlayback) return;
    wantsPlayback = false;
    playRequest++;
    video.pause();
  }

  function syncVideo() {
    if (!media.hasSource) return;
    if (frame.cue.phase === 'scan' && playing) {
      stopVideo();
      media.scan();
      return;
    }
    const watch = playing && frame.cue.phase === 'watch';
    if (!watch) stopVideo();
    media.seek(frame.videoTime);
    if (!watch || wantsPlayback) return;
    wantsPlayback = true;
    const request = ++playRequest;
    void video.play().catch((error: unknown) => {
      if (request !== playRequest || events.signal.aborted) return;
      if (error instanceof DOMException && error.name === 'NotSupportedError') media.discard();
      else d.notice('影片未自動播放，仍可使用時間軸查看');
    });
  }

  function transport() {
    const text = playing ? '暫停' : frame.cue.phase === 'result' ? '重播' : '播放';
    play.textContent = text;
    play.setAttribute('aria-label', text);
    viewer.controls.enabled = !playing;
  }

  function setPlaying(on: boolean) {
    if (on && frame.cue.phase === 'result') t = 0;
    playing = on;
    dirtyLook = true;
    previousNow = null;
    stateAt(timeline, t, frame, reduced.matches);
    if (on) d.resume();
    syncVideo();
    mediaDirty = false;
    transport();
    viewer.requestRender();
  }

  function jump(time: number, resume: boolean) {
    t = Math.max(0, Math.min(timeline.end, time));
    dirtyCamera = true;
    previousNow = null;
    playing = resume;
    stateAt(timeline, t, frame, reduced.matches);
    syncVideo();
    mediaDirty = false;
    transport();
    viewer.requestRender();
  }

  function renderCue() {
    const { cue } = frame;
    const { phase, beat } = cue;
    root.dataset.act = cue.act;
    root.dataset.phase = phase;
    skip.hidden = phase !== 'scan';
    const actIndex = cue.act === 'read' ? 0 : cue.act === 'recognize' ? 1 : 2;
    for (let i = 0; i < progressItems.length; i++) {
      if (i === actIndex) progressItems[i]!.setAttribute('aria-current', 'step');
      else progressItems[i]!.removeAttribute('aria-current');
    }
    const label = beat?.segment.label || (phase === 'scan' ? '讀取' : phase === 'result' ? '分析完成' : '觀看影片');
    caption.hidden = !beat;
    captionTitle.textContent = label;
    captionNote.textContent = phase === 'watch' ? '' : beat?.segment.note ?? '';
    if (phase === 'freeze') freeze.textContent = freezeLabel(frame.videoTime);
    placeholder.textContent = phase === 'watch' && beat ? label : '';
    currentLabel.textContent = beat ? label : '';
    currentLabel.hidden = !beat;

    const number = beat?.number ?? 0;
    const shot = shots[number - 1];
    const canShowScores = phase === 'read' && !!shot?.scores.length;
    scoresToggle.hidden = !canShowScores;
    if (!canShowScores) showScores(false);
    if (number !== shownBeat) {
      shownBeat = number;
      showScores(false);
      if (shot) {
        const title = document.createElement('h2');
        title.textContent = label;
        scores.replaceChildren(title, confidenceList(shot.scores));
        if (beat?.segment.note) {
          const note = document.createElement('p');
          note.textContent = beat.segment.note;
          title.after(note);
        }
        for (let i = 0; i < shot.rows.length; i++) {
          const row = shot.rows[i]!;
          const label = labels[i]!;
          label.name.textContent = `${row.title}・${rowSide(row)}`;
          label.tag.title = `${row.title}・${rowSide(row)}　${scoreText(row)}`;
          label.score.textContent = scoreText(row);
          label.score.style.setProperty('--cert', `${row.intensity * 100}%`);
        }
      }
    }

    for (let i = 0; i < segmentBlocks.length; i++) {
      const block = segmentBlocks[i]!;
      block.classList.toggle('is-current', i + 1 === number);
      block.classList.toggle('is-read', phase === 'result' || i + 1 < number);
    }
  }

  function tick(now: number) {
    if (playing) {
      const step = previousNow === null ? 0 : (now - previousNow) * speedValue / 1000;
      previousNow = now;
      // The presentation clock never waits for a decoder event. A slow clip catches up
      // during Watch, while Freeze and Read each get one explicit key-frame seek.
      t = Math.min(timeline.end, t + step);
    }
    const moved = t !== lastTime;
    if (moved || dirtyLook) stateAt(timeline, t, frame, reduced.matches);
    const changed = shownCue !== frame.cue;
    if (changed) {
      shownCue = frame.cue;
      renderCue();
    }
    if (changed || mediaDirty) {
      syncVideo();
      mediaDirty = false;
      lastCorrection = now;
    }
    if (playing && t >= timeline.end) setPlaying(false);
    if (frame.freezeMark !== lastFreezeMark) {
      lastFreezeMark = frame.freezeMark;
      screen.style.setProperty('--freeze-mark', String(frame.freezeMark));
    }
    if (playing && frame.cue.phase === 'watch' && media.hasSource && !media.seeking && !video.paused &&
        now - lastCorrection >= 650 && Math.abs(video.currentTime - frame.videoTime) > 0.24) {
      lastCorrection = now;
      media.seek(frame.videoTime);
    }
    if (moved) {
      lastTime = t;
      slider.valueAsNumber = t;
      rail.style.setProperty('--head', ratio(t));
      const second = Math.floor(t);
      if (second !== lastSecond || changed) {
        const time = `${clockLabel(t)} / ${clockLabel(timeline.end)}`;
        if (timeText.textContent !== time) timeText.textContent = time;
        const label = frame.cue.beat?.segment.label;
        slider.setAttribute('aria-valuetext', label ? `${time}，${label}` : time);
        lastSecond = second;
      }
      const count = Math.floor(frame.read * samples.length);
      if (shownSamples !== count) {
        for (let i = 0; i < ticks.length; i++) ticks[i]!.classList.toggle('is-read', i < count);
        counter.textContent = `讀取畫面 ${count}/${ticks.length}`;
        shownSamples = count;
      }
    }

    if (frame.split !== lastSplit || changed) {
      lastSplit = frame.split;
      root.style.setProperty('--split', String(frame.split));
      measureStage();
      viewer.resize(); // paint the new drawing buffer before this same animation frame presents
    }
    if (moved || dirtyLook || changed) {
      const reading = frame.cue.phase === 'scan' && !reduced.matches;
      for (let i = 0; i < ticks.length; i++) {
        const start = i * sampleSpacing;
        const duration = Math.min(MOVE_MS, READ_SECONDS * 1000 - start);
        const arrival = reading ? easeOut(clamp01((t * 1000 - start) / duration)) : Number(i < shownSamples);
        if (arrival === flights[i]) continue;
        flights[i] = arrival;
        ticks[i]!.style.setProperty('--arrival', String(arrival));
      }
      if (reading) {
        scan.style.translate = `0 ${frame.read * 100}%`;
        bodyScan.value.set(d.modelBox.max.y - frame.read * height, height * 0.065, 0.46);
      } else bodyScan.value.z = 0;
      const heatMoving = frame.cue.phase === 'swap' || frame.heatMix < 1;
      if (changed || dirtyLook || heatMoving || heatWasMoving) d.showCue(frame, changed);
      heatWasMoving = heatMoving;
      if (frame.cue.phase === 'result') {
        for (let i = 0; i < resultParts.length; i++) {
          const mix = reduced.matches ? 1 : easeOut(progress(frame.elapsed * 1000, i * FAST_MS, MOVE_MS));
          resultParts[i]!.style.opacity = String(mix);
          resultParts[i]!.style.translate = `0 ${(1 - mix) * 8}px`;
        }
      }
      dirtyLook = false;
    }
    if (changed || dirtyCamera || (moved && (frame.cue.phase === 'swap' || frame.cue.phase === 'return' || frame.cue.phase === 'result'))) {
      if (changed) {
        measureStage(); // the result sheet or scores panel may have changed the cell
        viewer.resize();
      }
      const { cue, previous, elapsed } = frame;
      const active = shots[(cue.beat?.number ?? 0) - 1]?.pose ?? home;
      const from = cue.phase === 'return' || cue.phase === 'read' ? active :
        cue.phase === 'result' ? shots[(previous.beat?.number ?? 0) - 1]?.pose ?? home : home;
      const to = cue.phase === 'swap' || cue.phase === 'read' ? active : home;
      const aspect = stageW && stageH ? stageW / stageH : viewer.camera.aspect;
      viewer.seekCamera(from, to, elapsed * 1000, (cue.end - cue.start) * 1000, aspect);
      dirtyCamera = false;
    }
    return playing;
  }

  function positionCallouts() {
    const shot = shots[(frame.cue.beat?.number ?? 0) - 1];
    const count = shot && (frame.cue.phase === 'read' || (frame.cue.phase === 'swap' && frame.split >= 0.8))
      ? Math.min(phone.matches ? 2 : 3, shot.rows.length) : 0;
    for (let i = 0; i < count; i++) {
      projected.copy(shot!.anchors[i]!).project(viewer.camera);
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
  scoresToggle.addEventListener('click', () => {
    if (scores.hidden && playing) setPlaying(false);
    showScores(scores.hidden === true);
    measureStage();
    viewer.resize();
  }, listener);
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
  const updateDuration = () => {
    if (media.hasSource && Number.isFinite(video.duration) && video.duration > 0) {
      setDuration(Math.min(video.duration, analysis.duration));
    }
  };
  video.addEventListener('durationchange', updateDuration, listener);
  video.addEventListener('loadedmetadata', () => {
    setVideoRatio(video.videoWidth, video.videoHeight);
    video.playbackRate = speedValue;
    updateDuration();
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
      case 'ArrowLeft': jump(event.shiftKey ? adjacentBeat(timeline, t, -1) : t - 0.5, false); break;
      case 'ArrowRight': jump(event.shiftKey ? adjacentBeat(timeline, t, 1) : t + 0.5, false); break;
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
