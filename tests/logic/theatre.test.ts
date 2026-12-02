import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { planFrames } from '../../bot/sampling.ts';
import { loadCatalog } from '../../src/data/load.ts';
import { validateHighlight } from '../../src/logic/highlight.ts';
import { adjacentBeat, cameraBias, composeTimeline, FREEZE_SECONDS, NO_VIDEO_WATCH_SECONDS, placeCallouts, prepareTimeline, rebasePlayhead, READ_SECONDS, sampleTimes, stateAt, SWAP_SECONDS, theatreEntry } from '../../src/logic/theatre.ts';
import { readFileSync } from 'node:fs';
import { decodeHighlightFragment } from '../../src/logic/link.ts';
import { theatreFacing, theatreFitDistance } from '../../src/scene/facing.ts';
import { deflateRawSync } from 'node:zlib';

const targets = { 'brachialis:L': 0.5 };
const segment = { t0: 1, t1: 3, at: 2, label: '上伸', note: '左手', targets: { ...targets, unknown: 1 } };
const timeline = { duration: 8, segments: [segment, { ...segment, t0: 4, t1: 6, at: 5 }] };
const video = { file: 'demo-1.mp4', duration: 8, width: 720, height: 1280, credit: '影片', source: 'https://commons.wikimedia.org/wiki/X' };
const base = { version: 1, targets };
const file = validateHighlight({ ...base, timeline });
const analysis = prepareTimeline(file, file.timeline!, loadCatalog());
const scene = composeTimeline(analysis, 8);

describe('optional analysis fields', () => {
  it('keeps valid fields and drops an unsafe credit URL independently of the credit', () => {
    const fields = { summary: '動作', priorities: [{ key: 'brachialis', reason: '上伸' }], confidence: { level: '中', reason: '背面' },
      provenance: '推估', video, timeline };
    expect(validateHighlight({ ...base, ...fields })).toEqual({ ...base, ...fields });
    for (const source of ['https://commons.wikimedia.org.evil.invalid/wiki/X', 'https://commons.wikimedia.org@evil.invalid/', 'http://commons.wikimedia.org/']) {
      expect(validateHighlight({ ...base, video: { ...video, source } }).video?.source).toBeUndefined();
    }
    expect(validateHighlight({ ...base, video: { ...video, file: '../demo.mp4' } }).video).toBeUndefined();
  });
  it('keeps base targets when optional fields exceed bounds or contain invalid values', () => {
    const tooLong = '字'.repeat(1201);
    expect(validateHighlight({ ...base, summary: tooLong, priorities: Array(6).fill({ key: 'a', reason: '' }),
      confidence: { level: '中', reason: tooLong }, provenance: tooLong, video: { ...video, credit: tooLong },
      timeline: { ...timeline, segments: [{ ...segment, targets: { a: Infinity } }] } })).toEqual(base);
    for (const invalid of [
      { ...timeline, duration: 3601 }, { ...timeline, duration: 0 },
      { ...timeline, segments: Array(61).fill(segment) },
      { ...timeline, segments: [segment, { ...segment, t0: 2, t1: 4 }] },
      { ...timeline, segments: [{ ...segment, t0: -1 }] },
      { ...timeline, segments: [{ ...segment, t1: 9 }] },
      { ...timeline, segments: [{ ...segment, label: 'a'.repeat(21) }] },
      { ...timeline, segments: [{ ...segment, note: 'a'.repeat(81) }] },
    ]) expect(validateHighlight({ ...base, timeline: invalid })).toEqual(base);
    expect(validateHighlight({ ...base, get summary() { throw new Error(); }, timeline })).toEqual({ ...base, timeline });
  });
  it('cuts a long title to 120 code points without splitting a surrogate pair', () => {
    const title = (t: unknown) => validateHighlight({ ...base, title: t }).title;
    expect(title('字'.repeat(120))).toBe('字'.repeat(120));
    expect(title('字'.repeat(121))).toBe('字'.repeat(120));
    expect(title('a'.repeat(5000))).toBe('a'.repeat(120));
    // 119 BMP characters, then astral ones: the 120th code point is a whole pair.
    expect(title(`${'a'.repeat(119)}😀😀`)).toBe(`${'a'.repeat(119)}😀`);
    expect(title('😀'.repeat(121))).toBe('😀'.repeat(120)); // 242 UTF-16 units → 240
    expect(title('😀'.repeat(61))).toBe('😀'.repeat(61)); // 122 units but only 61 code points: kept
  });
  it('holds the segment and priority caps against an array Proxy that misreports its length', () => {
    // Reports a small length once, then a large one to every later read (as for…of does).
    const lying = <T>(items: T[]) => {
      let reads = 0;
      return new Proxy(items, { get: (target, key, receiver) => key === 'length' ? (reads++ ? target.length : 1) : Reflect.get(target, key, receiver) });
    };
    const segments = Array.from({ length: 61 }, (_, i) => ({ ...segment, t0: i * 0.1, t1: i * 0.1 + 0.05, at: i * 0.1 + 0.025 }));
    expect(validateHighlight({ ...base, timeline: { duration: 8, segments: lying(segments) } }).timeline).toEqual({ duration: 8, segments: [segments[0]] });
    const priorities = Array(6).fill({ key: 'a', reason: '' });
    expect(validateHighlight({ ...base, priorities: lying(priorities) }).priorities).toEqual([{ key: 'a', reason: '' }]);
    // A length that grows past the cap is refused outright.
    const huge = (items: unknown[]) => new Proxy(items, { get: (target, key, receiver) => key === 'length' ? 1e9 : Reflect.get(target, key, receiver) });
    expect(validateHighlight({ ...base, timeline: { duration: 8, segments: huge(segments) } }).timeline).toBeUndefined();
    expect(validateHighlight({ ...base, priorities: huge(priorities) }).priorities).toBeUndefined();
  });
  it('opens the theatre by itself only for a demo; any other source is offered', () => {
    const withTimeline = validateHighlight({ ...base, timeline });
    expect(theatreEntry(withTimeline, true, 1)).toBe('open');
    expect(theatreEntry(withTimeline, false, 1)).toBe('offer');
    expect(theatreEntry(withTimeline, false, 0)).toBe('none');
    expect(theatreEntry(withTimeline, true, 0)).toBe('none');
    expect(theatreEntry(validateHighlight(base), true, 1)).toBe('none');
    expect(theatreEntry(null, false, 0)).toBe('none');
  });
  it('defaults invalid and missing key moments to the midpoint and accepts both ends', () => {
    for (const [at, expected] of [[undefined, 2], [NaN, 2], [0.9, 2], [3.1, 2], [1, 1], [3, 3]] as const) {
      const clip = validateHighlight({ ...base, timeline: { duration: 8, segments: [{ ...segment, at }] } });
      expect(clip.timeline?.segments[0]?.at).toBe(expected);
    }
  });
  it('reads a timeline already carried by a v1 fragment', async () => {
    const fragment = deflateRawSync(JSON.stringify({ ...base, timeline })).toString('base64url');
    expect(await decodeHighlightFragment(`#h=1.${fragment}`)).toEqual(file);
  });
});

describe('theatre playhead', () => {
  it('composes the watch, freeze, swap, hold and return on one reversible clock', () => {
    expect(stateAt(scene, -1).cue.phase).toBe('scan');
    const first = scene.blocks[0]!;
    const second = scene.blocks[1]!;
    expect(first.start).toBe(READ_SECONDS);
    expect(first.freeze - first.start).toBeCloseTo(2);
    expect(second.freeze - second.start).toBeCloseTo(3);
    const freeze = stateAt(scene, first.freeze);
    expect(freeze.cue.phase).toBe('freeze');
    expect(freeze.videoTime).toBe(2);
    expect(freeze.split).toBe(0);
    const swap = stateAt(scene, first.freeze + FREEZE_SECONDS + SWAP_SECONDS / 2);
    expect(swap.cue.phase).toBe('swap');
    expect(swap.split).toBeCloseTo(0.5);
    expect(swap.videoTime).toBe(2);
    const hold = stateAt(scene, first.freeze + FREEZE_SECONDS + SWAP_SECONDS + 0.2);
    expect(hold.cue.phase).toBe('read');
    expect(hold.cue.beat?.segment.label).toBe('上伸');
    expect(hold.split).toBe(1);
    expect([...hold.cue.heat]).toEqual([['brachialis:L', 0.5]]);
    const returning = stateAt(scene, first.end - SWAP_SECONDS / 2);
    expect(returning.cue.phase).toBe('return');
    expect(returning.cue.heat.size).toBe(0);
    expect(returning.split).toBeCloseTo(0.5);
    expect(returning.videoTime).toBe(2);
    expect(stateAt(scene, second.start + 1).videoTime).toBeCloseTo(3);
    expect(stateAt(scene, Infinity).videoTime).toBe(5);
    expect(stateAt(scene, Infinity).cue.heat).toEqual(hold.cue.heat);
    expect(stateAt(scene, hold.time)).toEqual(hold);
  });
  it('uses short missing-clip watches and rebases a read when metadata arrives', () => {
    const silent = composeTimeline(analysis, null);
    expect(silent.blocks[0]!.freeze - READ_SECONDS).toBeCloseTo(NO_VIDEO_WATCH_SECONDS);
    const short = composeTimeline(analysis, 3);
    expect(short.duration).toBe(3);
    expect(stateAt(short, Infinity).videoTime).toBe(3);
    const hold = stateAt(silent, silent.blocks[0]!.freeze + FREEZE_SECONDS + SWAP_SECONDS + 0.2);
    const resumed = stateAt(short, rebasePlayhead(hold, short));
    expect(resumed.cue.phase).toBe('read');
    expect(resumed.cue.beat).toBe(hold.cue.beat);
    expect(resumed.elapsed).toBeCloseTo(hold.elapsed);
    expect(adjacentBeat(scene, READ_SECONDS, 1)).toBe(scene.blocks[0]!.freeze);
    expect(adjacentBeat(scene, scene.blocks[1]!.freeze, -1)).toBe(scene.blocks[0]!.freeze);
  });
  it('settles the freeze marker on the playhead and omits it under reduced motion', () => {
    const at = scene.blocks[0]!.freeze;
    const settled = stateAt(scene, at + FREEZE_SECONDS / 2);
    expect(stateAt(scene, at - 0.01).freezeMark).toBe(0);
    expect(stateAt(scene, at).freezeMark).toBe(0);
    expect(settled.freezeMark).toBe(1);
    expect(stateAt(scene, at + FREEZE_SECONDS - 0.03).freezeMark).toBeLessThan(1);
    expect(stateAt(scene, at + FREEZE_SECONDS + 0.01).freezeMark).toBe(0);
    expect(stateAt(scene, settled.time, undefined, true).freezeMark).toBe(0);
    expect(stateAt(scene, settled.time)).toEqual(settled);
  });
  it('cross-cuts reduced motion and settles after the last hold with no tail', () => {
    const swap = scene.cues.find((cue) => cue.phase === 'swap')!;
    const back = scene.cues.find((cue) => cue.phase === 'return')!;
    expect(stateAt(scene, swap.start, undefined, true).split).toBe(1);
    expect(stateAt(scene, back.start, undefined, true).split).toBe(0);
    expect(scene.cues.at(-2)?.phase).toBe('read');
    expect(scene.cues.at(-1)?.phase).toBe('result');
  });
  it('uses the bot midpoint bins and favours the stronger anatomical side', () => {
    for (const duration of [3, 26.05, 58, 3600]) expect(sampleTimes(duration)).toEqual(planFrames(duration, 40));
    expect(cameraBias(new Map([['a:L', 0.7], ['a:R', 0.7]]))).toBe(0);
    expect(cameraBias(new Map([['a:L', 0.7]]))).toBeGreaterThan(0);
    expect(cameraBias(new Map([['a:R', 0.7]]))).toBeLessThan(0);
    expect(theatreFacing(0.2, [60, 90])).toBe(0.2);
    expect(theatreFacing(0.2, [12, 90])).toBe(Math.PI - 0.2);
  });
  it('fits the active bounds inside narrow and wide stage rectangles at either orientation', () => {
    const box = new THREE.Box3(new THREE.Vector3(-0.4, 0.3, -0.15), new THREE.Vector3(0.2, 1.75, 0.25));
    const aim = box.getCenter(new THREE.Vector3());
    const phi = 1.47;
    for (const aspect of [0.46, 0.95, 1.85]) {
      for (const theta of [0.38, Math.PI - 0.38]) {
        const camera = new THREE.PerspectiveCamera(35, aspect, 0.01, 20);
        const radius = theatreFitDistance(box, aim, theta, phi, camera.fov, aspect);
        camera.position.setFromSphericalCoords(radius, phi, theta).add(aim);
        camera.lookAt(aim);
        camera.updateMatrixWorld(true);
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
          const corner = new THREE.Vector3(x, y, z).project(camera);
          expect(Math.max(Math.abs(corner.x), Math.abs(corner.y))).toBeLessThan(0.820001);
        }
      }
    }
  });
  it('keeps clustered callouts in the stage and away from each other', () => {
    const points = Array.from({ length: 3 }, () => ({ x: 104, y: 58, left: 0, top: 0, visible: false }));
    placeCallouts(points, 3, 250, 154, 115, 36);
    for (const [i, p] of points.entries()) {
      expect(p.visible).toBe(true);
      expect(p.left).toBeGreaterThanOrEqual(6);
      expect(p.top + 36).toBeLessThan(154);
      for (const q of points.slice(0, i)) expect(Math.abs(p.top - q.top) >= 36 || Math.abs(p.left - q.left) >= 115).toBe(true);
    }
    placeCallouts(points, 3, 250, 20, 115, 36);
    expect(points.some((p) => p.visible)).toBe(false);
  });
  it.each(['stohr', 'toprope'])('loads %s demo data through all acts and back again', (name) => {
    const f = validateHighlight(JSON.parse(readFileSync(`public/demo/${name}.json`, 'utf8')));
    expect(f.video?.file).toBe(`${name}.mp4`);
    const prepared = composeTimeline(prepareTimeline(f, f.timeline!, loadCatalog()), f.video!.duration);
    const first = stateAt(prepared, READ_SECONDS);
    expect(first.cue.act).toBe('recognize');
    expect(first.cue.phase).toBe('watch');
    expect(first.cue.heat.size).toBe(0);
    expect(prepared.cues.some((cue) => cue.phase === 'read' && cue.heat.size > 0)).toBe(true);
    expect(stateAt(prepared, prepared.end).cue.heat.size).toBeGreaterThan(0);
    expect(stateAt(prepared, READ_SECONDS)).toEqual(first);
    expect(stateAt(prepared, 0).cue.act).toBe('read');
  });
});
