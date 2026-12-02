import type { Catalog } from '../data/types.ts';
import { parseKey } from '../data/keys.ts';
import { clamp01 } from './clamp.ts';
import { resolveHighlight, type HighlightFile, type HighlightSegment, type HighlightTimeline } from './highlight.ts';
import { easeOut, FAST_MS, heatSchedule, IGNITE_MS, progress, REVEAL_MS } from './motion.ts';

export const READ_SECONDS = 2.65;
export const RESULT_SECONDS = (REVEAL_MS + 3 * FAST_MS) / 1000;
const EMPTY = new Map<string, number>();

export interface Cue {
  // All cue times include the reading act. The segment itself retains the original video times.
  start: number;
  end: number;
  act: 'read' | 'recognize' | 'result';
  segment?: HighlightSegment;
  heat: Map<string, number>;
  load: ReadonlyMap<string, number>;
  ignition?: ReadonlyMap<string, number>;
}

export interface TheatreTimeline {
  duration: number;
  end: number;
  cues: Cue[];
  samples: number[];
  loadKeys: string[];
}

/**
 * What a newly applied highlight does with the theatre. Only a `?demo=` file opens it by itself:
 * a shared link, a `?highlight=` file or the JS API can carry anyone's text, so it is only offered
 * and the viewer opts in with the watch button.
 */
export function theatreEntry(file: Pick<HighlightFile, 'timeline'> | null, demo: boolean): 'open' | 'offer' | 'none' {
  if (!file?.timeline) return 'none';
  return demo ? 'open' : 'offer';
}

function heatOf(file: Pick<HighlightFile, 'targets'>, catalog: Catalog) {
  const { intensities } = resolveHighlight({ version: 1, targets: file.targets }, catalog);
  for (const [key, intensity] of intensities) if (!intensity) intensities.delete(key);
  return intensities;
}

/** Resolve catalog keys once and integrate completed stretches once, including silent gaps. */
export function prepareTimeline(file: HighlightFile, timeline: HighlightTimeline, catalog: Catalog): TheatreTimeline {
  const cues: Cue[] = [{ start: 0, end: READ_SECONDS, act: 'read', heat: EMPTY, load: EMPTY }];
  const load = new Map<string, number>();
  const add = (start: number, end: number, segment?: HighlightSegment) => {
    const heat = segment ? heatOf(segment, catalog) : EMPTY;
    const ignition = segment ? heatSchedule(
      Array.from(heat, ([key, intensity]) => ({ keys: [key], intensity })).sort((a, b) => b.intensity - a.intensity), FAST_MS,
    ) : undefined;
    cues.push({ start: READ_SECONDS + start, end: READ_SECONDS + end, act: 'recognize', segment, heat, load: new Map(load), ignition });
    for (const [key, value] of heat) load.set(key, (load.get(key) ?? 0) + value * (end - start));
  };
  let at = 0;
  for (const segment of timeline.segments) {
    if (at < segment.t0) add(at, segment.t0);
    add(segment.t0, segment.t1, segment);
    at = segment.t1;
  }
  if (at < timeline.duration) add(at, timeline.duration);
  const resultStart = READ_SECONDS + timeline.duration;
  const end = resultStart + RESULT_SECONDS;
  cues.push({ start: resultStart, end, act: 'result', heat: heatOf(file, catalog), load });
  return { duration: timeline.duration, end, cues, samples: sampleTimes(timeline.duration), loadKeys: Array.from(load.keys()) };
}

export interface Playhead {
  time: number;
  videoTime: number;
  index: number;
  cue: Cue;
  previous: Cue;
  elapsed: number;
  /** Mix of the departing heat into the destination look. Reduced motion uses the destination. */
  heatMix: number;
  read: number;
  samplesShown: number;
}

/** Pure with respect to time and inputs. The renderer can supply scratch storage for the result. */
export function stateAt(timeline: TheatreTimeline, time: number, out?: Playhead): Playhead {
  const t = Math.min(timeline.end, Math.max(0, Number.isNaN(time) ? 0 : time));
  let index = timeline.cues.length - 1;
  while (index > 0 && t < timeline.cues[index]!.start) index--;
  const cue = timeline.cues[index]!;
  const previous = timeline.cues[Math.max(0, index - 1)]!;
  const elapsed = t - cue.start;
  const read = clamp01(t / READ_SECONDS);
  const state = out ?? {} as Playhead;
  state.time = t;
  state.videoTime = Math.min(timeline.duration, Math.max(0, t - READ_SECONDS));
  state.index = index;
  state.cue = cue;
  state.previous = previous;
  state.elapsed = elapsed;
  state.heatMix = easeOut(progress(elapsed * 1000, 0, Math.min(IGNITE_MS, (cue.end - cue.start) * 1000)));
  state.read = read;
  state.samplesShown = Math.floor(read * timeline.samples.length);
  return state;
}

export function loadAt(cue: Cue, key: string, elapsed: number): number {
  const base = cue.load.get(key) ?? 0;
  return cue.segment ? base + (cue.heat.get(key) ?? 0) * Math.min(cue.segment.t1 - cue.segment.t0, elapsed) : base;
}

/** Lift early contributions out of the ghost look while retaining a fixed, monotonic load scale. */
export function residualStrength(load: number, peak: number): number {
  return 1 - (1 - clamp01(load / peak)) ** 3;
}

/** A row's remaining visual offset after another row crosses its load. */
export function loadCrossing(previous: number, next: number, otherFirstOnTie: boolean): number {
  const wasAhead = previous > 0 || (previous === 0 && otherFirstOnTie);
  const isAhead = next > 0 || (next === 0 && otherFirstOnTie);
  if (wasAhead === isAhead) return 0;
  // ponytail: slopes are linear within each cue. A window spanning a cue boundary approximates
  // the crossing with a single line. Split the window at boundaries if exact timing matters.
  const sinceCrossing = Math.abs(next) / (Math.abs(previous) + Math.abs(next));
  return (Number(wasAhead) - Number(isAhead)) * (1 - easeOut(sinceCrossing));
}

/** Same midpoint bins and frame budget as the bot's sampler. */
export function sampleTimes(duration: number): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const count = Math.min(40, Math.max(8, Math.ceil(duration)));
  return Array.from({ length: count }, (_, i) => ((i + 0.5) * duration) / count);
}

/** Turn towards the side carrying more estimated involvement. Symmetric segments stay centred. */
export function cameraBias(heat: ReadonlyMap<string, number>): number {
  let left = 0;
  let right = 0;
  for (const [key, amount] of heat) {
    const { side } = parseKey(key);
    if (side === 'L') left += amount;
    if (side === 'R') right += amount;
  }
  return left + right ? (left - right) / (left + right) * (Math.PI / 7) : 0;
}

export interface CalloutPoint {
  x: number;
  y: number;
  left: number;
  top: number;
  visible: boolean;
}

/** Fit callouts into either gutter of the body stage. Order 0..2 is strongest first. */
export function placeCallouts(points: readonly CalloutPoint[], count: number, width: number, height: number, w: number, h: number) {
  const pad = 6;
  for (let i = 0; i < count; i++) {
    const p = points[i]!;
    p.visible = false;
    if (p.x < 0 || p.x > width || p.y < 0 || p.y > height || width < w + 2 * pad || height < h + 2 * pad) continue;
    const top = Math.min(height - h - pad, Math.max(pad, p.y - h / 2));
    const leftSide = p.x < width / 2;
    // ponytail: up to three labels. Try adjacent slots before the opposite gutter.
    for (let lateral = 0; lateral < 2 && !p.visible; lateral++) {
      p.left = (leftSide !== Boolean(lateral)) ? pad : width - w - pad;
      for (let slot = 0; slot <= i * 2; slot++) {
        p.top = Math.min(height - h - pad, Math.max(pad, top + Math.ceil(slot / 2) * (slot % 2 ? 1 : -1) * (h + pad)));
        let overlaps = false;
        for (let j = 0; j < i; j++) {
          const q = points[j]!;
          if (q.visible && Math.abs(p.left - q.left) < w + pad && Math.abs(p.top - q.top) < h + pad - 1e-6) overlaps = true;
        }
        if (overlaps) continue;
        p.visible = true;
        break;
      }
    }
  }
}
