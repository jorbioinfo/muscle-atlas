import { describe, expect, it } from 'vitest';
import { createController, createLatest } from '../src/controller.ts';
import { visualFor, type VisualState } from '../src/scene/apply.ts';

const DEPTH: Record<string, number> = { lat: 0, fdp: 0.5, brachialis: 0.25 };

/** A controller over a plain store, recording the side effects it asks for. */
function setup(initial: Partial<VisualState> = {}) {
  let state: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null, ...initial };
  const log: string[] = [];
  const ctrl = createController({
    getState: () => state,
    setState: (p) => (state = { ...state, ...p }),
    depthOf: (id) => DEPTH[id],
    keysOf: (id) => (id in DEPTH ? [`${id}:L`, `${id}:R`] : []),
    glideSlider: (to) => {
      log.push(`glide ${to}`);
      state = { ...state, slider: to };
    },
    focus: (keys) => log.push(`focus ${keys.join(',')}`),
    clearFocus: () => log.push('clearFocus'),
  });
  return { ctrl, log, s: () => state };
}

const heat = () => new Map([['fdp:L', 0.9], ['fdp:R', 0.9], ['lat:L', 0.7]]);

describe('controller: selection', () => {
  it('a model click selects one key and focuses the camera; deselect releases it once', () => {
    const { ctrl, log, s } = setup();
    ctrl.selectKeys(['lat:L']);
    expect(s().selected).toEqual(['lat:L']);
    ctrl.deselect();
    ctrl.deselect(); // nothing selected: never moves the camera again
    expect(s().selected).toEqual([]);
    expect(log).toEqual(['focus lat:L', 'clearFocus']);
  });

  it('a search pick glides the slider to just uncover the muscle and selects every side', () => {
    const { ctrl, log, s } = setup({ slider: 0.8 });
    ctrl.selectMuscle('fdp');
    expect(s().slider).toBe(0.5);
    expect(s().selected).toEqual(['fdp:L', 'fdp:R']);
    expect(log).toEqual(['glide 0.5', 'focus fdp:L,fdp:R']);
    ctrl.deselect(); // no highlight: the slider stays where the pick put it
    expect(s().slider).toBe(0.5);
  });

  it('an unknown muscle id does nothing', () => {
    const { ctrl, log, s } = setup();
    ctrl.selectMuscle('nope');
    ctrl.selectRow({ muscleId: 'nope', keys: ['nope:L'] });
    expect(s().selected).toEqual([]);
    expect(log).toEqual([]);
  });
});

describe('controller: highlight', () => {
  it('setting a highlight drops the selection, solo and a stale hover', () => {
    const { ctrl, s } = setup({ hovered: 'lat:L' });
    ctrl.selectKeys(['lat:L']);
    ctrl.setHeat(heat());
    expect(s()).toMatchObject({ selected: [], solo: false, hovered: null });
    expect(s().heat?.get('fdp:L')).toBe(0.9);
  });

  it('clearing with no active highlight changes nothing (keeps a normal selection, no camera move)', () => {
    const { ctrl, log, s } = setup();
    ctrl.selectKeys(['lat:L']);
    expect(ctrl.clearHeat()).toBe(false);
    expect(s().selected).toEqual(['lat:L']);
    expect(log).toEqual(['focus lat:L']);
  });

  it('returning to the list restores the slider the row pick moved', () => {
    const { ctrl, s } = setup({ slider: 0.1 });
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L', 'fdp:R'] });
    expect(s().slider).toBe(0.5);
    ctrl.deselect(); // 「‹ 清單」 or Esc
    expect(s().slider).toBe(0.1);
    expect(s().heat).not.toBeNull();
  });

  it('picking a second row after returning restores to the original slider, not the first reveal', () => {
    const { ctrl, s } = setup({ slider: 0.1 });
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L'] });
    ctrl.selectRow({ muscleId: 'brachialis', keys: ['brachialis:L'] }); // e.g. API-driven
    ctrl.deselect();
    expect(s().slider).toBe(0.1);
  });

  it('a user slider move after a row pick is never undone', () => {
    const { ctrl, s } = setup({ slider: 0.1 });
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L'] });
    ctrl.userSlider(0.7);
    ctrl.deselect();
    expect(s().slider).toBe(0.7);
  });

  it('a search pick while a row is shown is not undone on deselect', () => {
    const { ctrl, s } = setup({ slider: 0.1 });
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L'] });
    ctrl.selectMuscle('brachialis');
    ctrl.deselect();
    expect(s().slider).toBe(0.25);
  });

  it('Esc layering: the first Esc leaves the card for the list, the next leaves the list alone', () => {
    const { ctrl, log, s } = setup();
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'lat', keys: ['lat:L'] });
    ctrl.deselect(); // Esc 1
    expect(s().selected).toEqual([]);
    expect(s().heat).not.toBeNull(); // the list is back
    const before = log.length;
    ctrl.deselect(); // Esc 2: nothing selected, highlight stays, no camera move
    expect(s().heat).not.toBeNull();
    expect(log.length).toBe(before);
  });

  it('solo while a highlight is active shows only the selection; clearing ends solo too', () => {
    const { ctrl, s } = setup();
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L'] });
    ctrl.setSolo(true); // the card's 「只看這條」
    expect(visualFor('lat:L', 0, s()).visible).toBe(false);
    expect(visualFor('fdp:L', 0.5, s()).opacity).toBe(1);
    ctrl.clearHeat();
    expect(s()).toMatchObject({ solo: false, selected: [], heat: null });
  });

  it('clearing the highlight while a card opened from the list shows: card closes, slider restored', () => {
    const { ctrl, log, s } = setup({ slider: 0.05 });
    ctrl.setHeat(heat());
    ctrl.selectRow({ muscleId: 'fdp', keys: ['fdp:L'] });
    expect(ctrl.clearHeat()).toBe(true);
    expect(s()).toMatchObject({ selected: [], heat: null, slider: 0.05, hovered: null });
    expect(log).toContain('clearFocus');
  });
});

describe('createLatest', () => {
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };
  it('run: a slow result is dropped when another request began meanwhile (the ?highlight race)', async () => {
    const latest = createLatest();
    const applied: string[] = [];
    const slow = deferred<string>();
    const url = latest.run(() => slow.promise, (v) => applied.push(v)); // the URL fetch starts
    latest.begin(); // muscleAtlas.highlight(...) is called while it is in flight
    applied.push('api');
    slow.resolve('url');
    expect(await url).toBe(false);
    expect(applied).toEqual(['api']);
  });
  it('run: applies the result when nothing else began', async () => {
    const latest = createLatest();
    const applied: string[] = [];
    expect(await latest.run(async () => 'url', (v) => applied.push(v))).toBe(true);
    expect(applied).toEqual(['url']);
  });

  it('only the most recent request stays current', () => {
    const latest = createLatest();
    const a = latest.begin();
    expect(a()).toBe(true);
    const b = latest.begin();
    expect(a()).toBe(false);
    expect(b()).toBe(true);
  });
});
