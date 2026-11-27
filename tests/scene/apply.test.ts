import { describe, expect, it } from 'vitest';
import { visualFor, type VisualState } from '../../src/scene/apply.ts';

const base: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };
const st = (p: Partial<VisualState>): VisualState => ({ ...base, ...p });

describe('visualFor', () => {
  it('shows everything fully at slider 0', () => {
    const v = visualFor('a:L', 0, base);
    expect(v).toEqual({ opacity: 1, visible: true, pickable: true, hovered: false, dimmed: false });
  });

  it('follows layerOpacity and hides at opacity 0', () => {
    const v = visualFor('a:L', 0, st({ slider: 0.25 }));
    expect(v.opacity).toBe(0);
    expect(v.visible).toBe(false);
    expect(v.pickable).toBe(false);
  });

  it('half-faded meshes are visible but not pickable', () => {
    const v = visualFor('a:L', 0, st({ slider: 0.15 }));
    expect(v.opacity).toBeGreaterThan(0);
    expect(v.opacity).toBeLessThanOrEqual(0.5);
    expect(v.visible).toBe(true);
    expect(v.pickable).toBe(false);
    expect(visualFor('a:L', 0, st({ slider: 0.1 })).pickable).toBe(true);
  });

  it('only marks a visible mesh as hovered', () => {
    expect(visualFor('a:L', 0, st({ hovered: 'a:L' })).hovered).toBe(true);
    expect(visualFor('a:R', 0, st({ hovered: 'a:L' })).hovered).toBe(false);
    expect(visualFor('a:L', 0, st({ hovered: 'a:L', slider: 1 })).hovered).toBe(false);
  });

  it('dims everything except the selection', () => {
    const s = st({ selected: ['a:L', 'a:R'] });
    expect(visualFor('a:L', 0, s).dimmed).toBe(false);
    expect(visualFor('a:R', 0, s).dimmed).toBe(false);
    expect(visualFor('b:L', 0, s).dimmed).toBe(true);
  });

  it('solo shows only the selection, at full opacity, undimmed', () => {
    const s = st({ selected: ['a:L'], solo: true, slider: 1 });
    expect(visualFor('a:L', 0, s)).toMatchObject({ opacity: 1, visible: true, pickable: true, dimmed: false });
    expect(visualFor('b:L', 1, s)).toMatchObject({ opacity: 0, visible: false, pickable: false });
  });

  it('solo with empty selection behaves like normal layering', () => {
    expect(visualFor('a:L', 1, st({ solo: true, slider: 1 })).visible).toBe(true);
  });
});

import { applyState } from '../../src/scene/apply.ts';
import { buildModel } from '../../src/scene/model.ts';
import { fixtureCatalog, fixtureScene } from './fixture.ts';

describe('applyState on a model', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const entry = (k: string) => model.entries.find((e) => e.key === k)!;

  it('keeps fully opaque meshes on the opaque path', () => {
    applyState(model, catalog, base);
    const e = entry('outer:L');
    expect(e.belly.transparent).toBe(false);
    expect(e.belly.depthWrite).toBe(true);
    expect(e.meshes.every((m) => m.visible)).toBe(true);
    expect(e.proxies.every((p) => !p.visible)).toBe(true);
  });

  it('fading meshes blend without depth write and enable their depth twins', () => {
    applyState(model, catalog, st({ slider: 0.25 })); // outer (depth 0) at opacity 0, sheet (0.5) untouched
    applyState(model, catalog, st({ slider: 0.1 })); // outer fading at 0.6
    const e = entry('outer:L');
    expect(e.belly.transparent).toBe(true);
    expect(e.belly.depthWrite).toBe(false);
    expect(e.belly.opacity).toBeCloseTo(0.6);
    expect(e.tendon.opacity).toBeCloseTo(0.6);
    expect(e.proxies.every((p) => p.visible)).toBe(true);
  });

  it('hides meshes at opacity 0 and returns them to opaque afterwards', () => {
    applyState(model, catalog, st({ slider: 0.4 }));
    expect(entry('outer:L').meshes.every((m) => !m.visible)).toBe(true);
    applyState(model, catalog, base);
    const e = entry('outer:L');
    expect(e.meshes.every((m) => m.visible)).toBe(true);
    expect(e.belly.transparent).toBe(false);
    expect(e.proxies.every((p) => !p.visible)).toBe(true);
  });

  it('dims unselected entries and brightens the hovered one', () => {
    applyState(model, catalog, st({ selected: ['inner:L'], hovered: 'outer:L' }));
    const sat = (c: { getHSL(t: { h: number; s: number; l: number }): unknown }) => {
      const t = { h: 0, s: 0, l: 0 };
      c.getHSL(t);
      return t.s;
    };
    expect(sat(entry('outer:L').belly.color)).toBeLessThan(sat(entry('inner:L').belly.color));
    expect(entry('outer:L').belly.emissive.getHex()).not.toBe(0);
    expect(entry('inner:L').belly.emissive.getHex()).toBe(0);
    applyState(model, catalog, base);
    expect(entry('outer:L').belly.emissive.getHex()).toBe(0);
  });
});
