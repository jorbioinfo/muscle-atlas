import type { Catalog } from '../data/types.ts';
import { parseKey } from '../data/keys.ts';
import { clamp01 } from './clamp.ts';
import { resolveHighlight, type HighlightFile, type HighlightSegment, type HighlightTimeline } from './highlight.ts';
import { easeInOut, easeOut, FAST_MS, heatSchedule, IGNITE_MS, progress, REVEAL_MS } from './motion.ts';

export const READ_SECONDS = 2.65;
export const RESULT_SECONDS = (REVEAL_MS + 3 * FAST_MS) / 1000;
export const FREEZE_SECONDS = 0.55;
export const SWAP_SECONDS = REVEAL_MS / 1000;
export const READ_HOLD_SECONDS = 3;
export const NO_VIDEO_WATCH_SECONDS = 0.65;
const EMPTY = new Map<string, number>();

export interface Beat {
  number: number;
  segment: HighlightSegment;
  heat: Map<string, number>;
  ignition: ReadonlyMap<string, number>;
  hold: number;
}

export interface Cue {
  start: number;
  end: number;
  act: 'read' | 'recognize' | 'result';
  phase: 'scan' | 'watch' | 'freeze' | 'swap' | 'read' | 'return' | 'result';
  beat: Beat | null;
  videoFrom: number;
  videoTo: number;
  heat: Map<string, number>;
  ignition?: ReadonlyMap<string, number>;
}

export interface TheatreAnalysis {
  duration: number;
  beats: Beat[];
  result: Map<string, number>;
}

export interface TheatreTimeline {
  duration: number;
  end: number;
  cues: Cue[];
  blocks: { start: number; freeze: number; end: number; beat: Beat }[];
}

/** A shared file opts in, and a result with no recognized muscles has no theatre entry. */
export function theatreEntry(
  file: Pick<HighlightFile, 'timeline'> | null, demo: boolean, lit: number,
): 'open' | 'offer' | 'none' {
  if (!file?.timeline || !lit) return 'none';
  return demo ? 'open' : 'offer';
}

function heatOf(file: Pick<HighlightFile, 'targets'>, catalog: Catalog) {
  const { intensities } = resolveHighlight({ version: 1, targets: file.targets }, catalog);
  for (const [key, score] of intensities) if (!score) intensities.delete(key);
  return intensities;
}

export function prepareTimeline(file: HighlightFile, timeline: HighlightTimeline, catalog: Catalog): TheatreAnalysis {
  const beats = timeline.segments.map((segment, i): Beat => {
    const heat = heatOf(segment, catalog);
    const ranked = Array.from(heat, ([key, intensity]) => ({ keys: [key], intensity })).sort((a, b) => b.intensity - a.intensity);
    return {
      number: i + 1, segment, heat, ignition: heatSchedule(ranked, FAST_MS),
      hold: READ_HOLD_SECONDS + Math.min(1.2, Math.max(0, heat.size - 8) * 0.025),
    };
  });
  return { duration: timeline.duration, beats, result: heatOf(file, catalog) };
}

/** Null means no clip. Metadata can shorten the clock without re-resolving the analysis. */
export function composeTimeline(analysis: TheatreAnalysis, mediaDuration: number | null): TheatreTimeline {
  const duration = mediaDuration === null ? analysis.duration : Math.min(analysis.duration, mediaDuration);
  const cues: Cue[] = [];
  const blocks: TheatreTimeline['blocks'] = [];
  let time = 0;
  let videoTime = 0;
  const add = (phase: Cue['phase'], length: number, beat: Beat | null, videoTo = videoTime) => {
    if (length <= 0) return;
    const act = phase === 'scan' ? 'read' : phase === 'result' ? 'result' : 'recognize';
    const hot = phase === 'swap' || phase === 'read';
    const heat = phase === 'result' ? analysis.result : hot && beat ? beat.heat : EMPTY;
    cues.push({ start: time, end: time + length, act, phase, beat, videoFrom: videoTime, videoTo, heat,
      ignition: phase === 'swap' ? beat?.ignition : undefined });
    time += length;
    videoTime = videoTo;
  };

  add('scan', READ_SECONDS, null);
  for (const [i, beat] of analysis.beats.entries()) {
    const start = time;
    const { t0, t1, at = (t0 + t1) / 2 } = beat.segment;
    const moment = Math.min(at, duration);
    add('watch', mediaDuration === null ? NO_VIDEO_WATCH_SECONDS : moment - videoTime, beat, moment);
    const freeze = time;
    add('freeze', FREEZE_SECONDS, beat);
    add('swap', SWAP_SECONDS, beat);
    add('read', beat.hold, beat);
    if (i < analysis.beats.length - 1) add('return', SWAP_SECONDS, beat);
    blocks.push({ start, freeze, end: time, beat });
  }
  if (!analysis.beats.length && mediaDuration !== null) add('watch', duration, null, duration);
  add('result', RESULT_SECONDS, null);
  return { duration, end: time, cues, blocks };
}

export interface Playhead {
  time: number;
  videoTime: number;
  index: number;
  cue: Cue;
  previous: Cue;
  elapsed: number;
  /** 0 is video hero, 1 is anatomy hero. */
  split: number;
  freezeMark: number;
  heatMix: number;
  read: number;
}

/** Pure with respect to time and inputs. The renderer can supply scratch storage for the result. */
export function stateAt(timeline: TheatreTimeline, time: number, out?: Playhead, reduced = false): Playhead {
  const t = Math.min(timeline.end, Math.max(0, Number.isNaN(time) ? 0 : time));
  let index = timeline.cues.length - 1;
  while (index > 0 && t < timeline.cues[index]!.start) index--;
  const cue = timeline.cues[index]!;
  const previous = timeline.cues[Math.max(0, index - 1)]!;
  const elapsed = t - cue.start;
  const fraction = clamp01(elapsed / (cue.end - cue.start));
  const move = reduced ? 1 : easeInOut(fraction);
  const state = out ?? {} as Playhead;
  state.time = t;
  state.videoTime = cue.videoFrom + (cue.videoTo - cue.videoFrom) * fraction;
  state.index = index;
  state.cue = cue;
  state.previous = previous;
  state.elapsed = elapsed;
  state.split = cue.phase === 'swap' ? move : cue.phase === 'return' ? 1 - move :
    cue.phase === 'read' || cue.phase === 'result' ? 1 : 0;
  const elapsedMs = elapsed * 1000;
  state.freezeMark = !reduced && cue.phase === 'freeze'
    ? easeOut(progress(elapsedMs, 0, FAST_MS)) *
      (1 - easeInOut(progress(elapsedMs, FREEZE_SECONDS * 1000 - FAST_MS, FAST_MS)))
    : 0;
  state.heatMix = reduced || cue.heat === previous.heat ? 1 :
    easeOut(progress(elapsed * 1000, 0, Math.min(IGNITE_MS, (cue.end - cue.start) * 1000)));
  state.read = clamp01(t / READ_SECONDS);
  return state;
}

/** Keep the same phase on attachment, metadata correction, or loss of a clip. */
export function rebasePlayhead(frame: Playhead, timeline: TheatreTimeline): number {
  const cue = timeline.cues.find((next) => next.phase === frame.cue.phase && next.beat === frame.cue.beat);
  if (cue) return cue.start + (cue.end - cue.start) * (frame.elapsed / (frame.cue.end - frame.cue.start));
  return timeline.cues.find((next) => next.phase === 'freeze' && next.beat === frame.cue.beat)?.start ??
    (timeline.cues.at(-1)?.start ?? 0);
}

export function adjacentBeat(timeline: TheatreTimeline, time: number, direction: -1 | 1): number {
  if (direction > 0) return timeline.blocks.find((block) => block.freeze > time + 0.01)?.freeze ?? timeline.cues.at(-1)!.start;
  for (let i = timeline.blocks.length - 1; i >= 0; i--) {
    if (timeline.blocks[i]!.freeze < time - 0.01) return timeline.blocks[i]!.freeze;
  }
  return 0;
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
