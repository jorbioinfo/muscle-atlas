import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { planFrames } from '../../bot/sampling.ts';
import { loadCatalog } from '../../src/data/load.ts';
import { validateHighlight } from '../../src/logic/highlight.ts';
import { cameraBias, loadAt, loadCrossing, placeCallouts, prepareTimeline, READ_SECONDS, residualStrength, sampleTimes, stateAt, theatreEntry } from '../../src/logic/theatre.ts';
import { readFileSync } from 'node:fs';
import { decodeHighlightFragment } from '../../src/logic/link.ts';
import { theatreFacing, theatreFitDistance } from '../../src/scene/facing.ts';
import { deflateRawSync } from 'node:zlib';

const targets = { 'brachialis:L': 0.5 };
const segment = { t0: 1, t1: 3, label: '上伸', note: '左手', targets: { ...targets, unknown: 1 } };
const timeline = { duration: 8, segments: [segment, { ...segment, t0: 4, t1: 6 }] };
const video = { file: 'demo-1.mp4', duration: 8, width: 720, height: 1280, credit: '影片', source: 'https://commons.wikimedia.org/wiki/X' };
const base = { version: 1, targets };
const file = validateHighlight({ ...base, timeline });
const scene = prepareTimeline(file, file.timeline!, loadCatalog());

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
    const segments = Array.from({ length: 61 }, (_, i) => ({ ...segment, t0: i * 0.1, t1: i * 0.1 + 0.05 }));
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
    expect(theatreEntry(withTimeline, true)).toBe('open');
    expect(theatreEntry(withTimeline, false)).toBe('offer');
    expect(theatreEntry(validateHighlight(base), true)).toBe('none');
    expect(theatreEntry(null, false)).toBe('none');
  });
  it('reads a timeline already carried by a v1 fragment', async () => {
    const fragment = deflateRawSync(JSON.stringify({ ...base, timeline })).toString('base64url');
    expect(await decodeHighlightFragment(`#h=1.${fragment}`)).toEqual(file);
  });
});

describe('theatre playhead', () => {
  it('has half-open segment boundaries, rests in gaps and resolves the final heat', () => {
    expect(stateAt(scene, -1).cue.act).toBe('read');
    expect(stateAt(scene, READ_SECONDS).cue.segment).toBeUndefined();
    const active = stateAt(scene, READ_SECONDS + 1);
    expect(active.cue.segment?.label).toBe('上伸');
    expect([...active.cue.heat]).toEqual([['brachialis:L', 0.5]]);
    expect(stateAt(scene, READ_SECONDS + 3).cue.segment).toBeUndefined();
    expect(stateAt(scene, Infinity).cue.act).toBe('result');
    expect(stateAt(scene, Infinity).cue.heat).toEqual(active.cue.heat);
  });
  it('accumulates sided intensity times elapsed seconds, independently of seek direction', () => {
    const scratch = stateAt(scene, 0);
    for (const [videoTime, expected] of [[7, 2], [4.5, 1.25], [2, 0.5], [3, 1], [0, 0]] as const) {
      const result = stateAt(scene, READ_SECONDS + videoTime, scratch);
      expect(result).toBe(scratch);
      expect(loadAt(result.cue, 'brachialis:L', result.elapsed)).toBeCloseTo(expected);
    }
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
  it('keeps the earlier glute load readable through the later Stohr moves and end gap', () => {
    const f = validateHighlight(JSON.parse(readFileSync('public/demo/stohr.json', 'utf8')));
    const prepared = prepareTimeline(f, f.timeline!, loadCatalog());
    const peak = Math.max(...prepared.cues.at(-1)!.load.values());
    const key = 'gluteus-maximus:L';
    const move = stateAt(prepared, READ_SECONDS + 18);
    const gap = stateAt(prepared, READ_SECONDS + 25);
    expect(move.cue.heat.has(key)).toBe(false);
    expect(gap.cue.segment).toBeUndefined();
    const afterMove = residualStrength(loadAt(move.cue, key, move.elapsed), peak);
    expect(afterMove).toBeGreaterThan(0.5);
    expect(residualStrength(loadAt(gap.cue, key, gap.elapsed), peak)).toBeGreaterThan(afterMove);
    expect(residualStrength(0, peak)).toBe(0);
  });
  it('reorders two crossing loads in opposite directions from the same playhead', () => {
    expect(loadCrossing(-1, -2, false)).toBe(0);
    expect(loadCrossing(-1, 0, true)).toBe(-1);
    expect(loadCrossing(-1, 1, false)).toBe(-0.25);
    expect(loadCrossing(1, -1, true)).toBe(0.25);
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
    const prepared = prepareTimeline(f, f.timeline!, loadCatalog());
    const first = stateAt(prepared, READ_SECONDS);
    expect(first.cue.act).toBe('recognize');
    expect(first.cue.heat.size).toBeGreaterThan(0);
    expect(stateAt(prepared, prepared.end).cue.heat.size).toBeGreaterThan(0);
    expect(stateAt(prepared, READ_SECONDS)).toEqual(first);
    expect(stateAt(prepared, 0).cue.act).toBe('read');
  });
});
