import * as THREE from 'three';
import { expect, it } from 'vitest';
import { heatSchedule, IGNITE_MS } from '../../src/logic/motion.ts';
import { composeTimeline, prepareTimeline, stateAt } from '../../src/logic/theatre.ts';
import { createModelMotion, heatColor, type VisualState } from '../../src/scene/apply.ts';
import { fxOf } from '../../src/scene/look.ts';
import { buildModel, MUSCLE_COLOR } from '../../src/scene/model.ts';
import { preparePickPass } from '../../src/scene/picking.ts';
import { fixtureCatalog, fixtureScene } from './fixture.ts';

const initial: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };

it('uses target picking on a model fading in either direction and never invalidates its shader', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const outer = model.entries.find((entry) => entry.key === 'outer:L')!;
  const motion = createModelMotion(model, catalog, initial);
  const peel = { ...initial, slider: 1 };
  const ids = model.entries.map(() => new THREE.MeshBasicMaterial());
  const black = new THREE.MeshBasicMaterial();
  const version = outer.belly.version;
  motion.retarget(peel, 100, false);
  expect(outer.meshes[0]!.visible).toBe(true);
  const restoreOut = preparePickPass(model, catalog, peel, ids, black);
  expect(outer.meshes[0]!.visible).toBe(false);
  restoreOut();
  motion.advance(160);
  expect(outer.belly.opacity).toBeCloseTo(0.25);
  expect(outer.belly.transparent).toBe(true);
  motion.retarget(initial, 160, false);
  motion.advance(160);
  expect(outer.belly.opacity).toBeCloseTo(0.25);
  const restoreIn = preparePickPass(model, catalog, initial, ids, black);
  expect(outer.meshes[0]!.material).toBe(ids[model.entries.indexOf(outer)]);
  expect(outer.meshes[0]!.visible).toBe(true);
  restoreIn();
  motion.finish();
  expect(outer.belly.opacity).toBe(1);
  expect(outer.belly.transparent).toBe(false);
  expect(outer.belly.version).toBe(version);
  expect(motion.advance(500)).toBe(false);
});

it('ignites in order, keeps the weaker beat during a hover, and settles a replacement at once on reduce', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const motion = createModelMotion(model, catalog, initial);
  const rows = [{ intensity: 1, keys: ['outer:L'] }, { intensity: 0.5, keys: ['inner:L'] }];
  const heat = new Map(rows.map(({ keys, intensity }) => [keys[0]!, intensity]));
  const state = { ...initial, heat };
  const strong = model.entries.find((entry) => entry.key === 'outer:L')!;
  const weak = model.entries.find((entry) => entry.key === 'inner:L')!;
  motion.retarget(state, 100, false, heatSchedule(rows));
  motion.advance(120);
  expect(strong.belly.color.equals(MUSCLE_COLOR)).toBe(false);
  expect(weak.belly.color.equals(MUSCLE_COLOR)).toBe(true);
  motion.retarget({ ...state, hovered: weak.key }, 120, false);
  motion.advance(137);
  expect(weak.belly.color.equals(MUSCLE_COLOR)).toBe(true);
  expect(fxOf(weak.belly).rim.value).toBeGreaterThan(0);
  motion.advance(138 + IGNITE_MS);
  expect(weak.belly.color.equals(heatColor(0.5, new THREE.Color()))).toBe(true);
  motion.retarget({ ...initial, heat: new Map([['outer:L', 0.25]]) }, 400, false);
  motion.advance(430);
  motion.retarget(initial, 430, false);
  motion.finish();
  expect(strong.belly.color.equals(MUSCLE_COLOR)).toBe(true);
  expect(weak.belly.opacity).toBe(1);
  expect(motion.advance(431)).toBe(false);
});

it('lights a theatre cue in order, dims lower confidence and settles to neutral on return', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const motion = createModelMotion(model, catalog, initial);
  const strong = model.entries.find(({ key }) => key === 'inner:L')!;
  const weak = model.entries.find(({ key }) => key === 'outer:L')!;
  const ghost = model.entries.find(({ key }) => key === 'sheet:L')!;
  const targets = { inner: 0.9, outer: 0.45 };
  const segment = { t0: 0, t1: 1, label: '上伸', note: '', targets };
  const timeline = composeTimeline(prepareTimeline({ version: 1, targets }, {
    duration: 3, segments: [segment, { ...segment, t0: 2, t1: 3 }],
  }, catalog), 3);
  const swap = timeline.cues.find((cue) => cue.phase === 'swap')!;
  const read = timeline.cues.find((cue) => cue.phase === 'read')!;
  const back = timeline.cues.find((cue) => cue.phase === 'return')!;
  function show(time: number, instant = false) {
    const frame = stateAt(timeline, time);
    motion.seek({ ...initial, heat: frame.cue.heat }, frame, instant);
  }
  show(swap.start + 0.02);
  expect(strong.belly.opacity).toBeGreaterThan(weak.belly.opacity);
  show(swap.start + 0.28 * IGNITE_MS / 1000);
  const beat = fxOf(strong.belly).rim.value;
  show(read.start + 0.2);
  const steady = fxOf(strong.belly).rim.value;
  expect(beat).toBeGreaterThan(1.5 * steady);
  expect(strong.belly.opacity).toBeGreaterThan(weak.belly.opacity);
  expect(weak.belly.opacity).toBeGreaterThan(0.5);
  expect(steady).toBeGreaterThan(fxOf(weak.belly).rim.value);
  show(swap.start + 0.02, true);
  expect(fxOf(strong.belly).rim.value).toBe(steady);
  show(back.start + 0.04);
  expect(strong.belly.opacity).toBeGreaterThan(ghost.belly.opacity);
  show(back.end);
  expect(strong.belly.opacity).toBeCloseTo(ghost.belly.opacity);
  expect(strong.belly.emissive.getHex()).toBe(0);
  expect(ghost.proxies[0]!.visible).toBe(false);
  model.dispose();
});
