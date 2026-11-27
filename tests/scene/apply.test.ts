import { describe, expect, it } from 'vitest';
import { visualFor, type VisualState } from '../../src/scene/apply.ts';

const base: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };
const st = (p: Partial<VisualState>): VisualState => ({ ...base, ...p });

describe('visualFor', () => {
  it('shows everything fully at slider 0', () => {
    const v = visualFor('a:L', 0, base);
    expect(v).toEqual({ opacity: 1, visible: true, pickable: true, hovered: false, dimmed: false, selected: false });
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
import { buildModel, MUSCLE_COLOR } from '../../src/scene/model.ts';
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
    // the selection gets only a slight lift, well below a hover
    const lum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;
    expect(lum(entry('inner:L').belly.emissive)).toBeLessThan(lum(entry('outer:L').belly.emissive));
    applyState(model, catalog, base);
    expect(entry('outer:L').belly.emissive.getHex()).toBe(0);
  });
});

import { HEAT_GHOST_OPACITY, heatColor, heatLook } from '../../src/scene/apply.ts';
import * as THREE from 'three';

describe('heatColor', () => {
  const hsl = (t: number) => {
    const o = { h: 0, s: 0, l: 0 };
    heatColor(t, new THREE.Color()).getHSL(o, THREE.SRGBColorSpace); // as displayed
    return o;
  };
  it('runs from warm yellow to red', () => {
    expect(hsl(0).h * 360).toBeGreaterThan(38);
    expect(hsl(0).h * 360).toBeLessThan(55);
    expect(hsl(1).h * 360).toBeLessThan(10);
    expect(hsl(0.5).h * 360).toBeGreaterThan(18); // orange in the middle
    expect(hsl(0.5).h * 360).toBeLessThan(35);
  });
  it('is monotonic: hue never rises as intensity grows', () => {
    let prev = Infinity;
    for (let i = 0; i <= 100; i++) {
      const h = hsl(i / 100).h;
      expect(h).toBeLessThanOrEqual(prev + 1e-9);
      prev = h;
    }
  });
  it('stays saturated and clamps out-of-range input', () => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(hsl(t).s).toBeGreaterThan(0.6);
    expect(heatColor(-1, new THREE.Color()).getHex()).toBe(heatColor(0, new THREE.Color()).getHex());
    expect(heatColor(2, new THREE.Color()).getHex()).toBe(heatColor(1, new THREE.Color()).getHex());
  });
});

describe('heat in visualFor / heatLook', () => {
  const heat = new Map([['lit:L', 0.8]]);
  it('ghosts un-highlighted entries: faint and never pickable', () => {
    const v = visualFor('other:L', 0, st({ heat }));
    expect(v.opacity).toBe(HEAT_GHOST_OPACITY);
    expect(v.visible).toBe(true);
    expect(v.pickable).toBe(false);
    expect(heatLook('other:L', st({ heat }))).toEqual({ heat: null, ghost: true });
  });
  it('highlighted entries keep the normal layer rule, so the slider still peels them', () => {
    expect(visualFor('lit:L', 0, st({ heat }))).toMatchObject({ opacity: 1, pickable: true });
    expect(visualFor('lit:L', 0, st({ heat, slider: 0.5 }))).toMatchObject({ visible: false, pickable: false });
    expect(heatLook('lit:L', st({ heat }))).toEqual({ heat: 0.8, ghost: false });
  });
  it('a ghost peeled by the slider disappears entirely', () => {
    expect(visualFor('other:L', 0, st({ heat, slider: 0.5 })).visible).toBe(false);
  });
  it('a selected un-highlighted entry (picked from search) is shown normally', () => {
    const s = st({ heat, selected: ['other:L'] });
    expect(visualFor('other:L', 0, s)).toMatchObject({ opacity: 1, pickable: true });
    expect(heatLook('other:L', s)).toEqual({ heat: null, ghost: false });
  });
  it('no heat: nothing is ghosted', () => {
    expect(heatLook('other:L', base)).toEqual({ heat: null, ghost: false });
  });
  it('applyState colours highlighted belly and tendon, ghosts the rest', () => {
    const catalog = fixtureCatalog();
    const model = buildModel(fixtureScene(), catalog);
    const e = (k: string) => model.entries.find((x) => x.key === k)!;
    applyState(model, catalog, st({ heat: new Map([['inner:L', 1]]) }));
    const red = heatColor(1, new THREE.Color());
    expect(e('inner:L').belly.color.getHex()).toBe(red.getHex());
    expect(e('inner:L').belly.transparent).toBe(false);
    const hTendon = { h: 0, s: 0, l: 0 };
    e('outer:L').tendon.color.getHSL(hTendon); // ghost: low saturation, semi-transparent
    expect(e('outer:L').belly.opacity).toBe(HEAT_GHOST_OPACITY);
    expect(e('outer:L').belly.transparent).toBe(true);
    const hGhost = { h: 0, s: 0, l: 0 };
    e('outer:L').belly.color.getHSL(hGhost);
    expect(hGhost.s).toBeLessThanOrEqual(0.16); // quiet …
    expect(hGhost.s).toBeGreaterThan(0.05); // … but still a warm muscle hue, never tendon-white
    expect(hGhost.h * 360).toBeLessThan(20);
    applyState(model, catalog, base);
    expect(e('inner:L').belly.color.getHex()).toBe(MUSCLE_COLOR.getHex());
    expect(e('outer:L').belly.opacity).toBe(1);
  });
  it('tints highlighted tendons with the heat colour too', () => {
    const catalog = fixtureCatalog();
    const model = buildModel(fixtureScene(), catalog);
    const outer = model.entries.find((x) => x.key === 'outer:L')!;
    applyState(model, catalog, st({ heat: new Map([['outer:L', 1]]) }));
    const o = { h: 0, s: 0, l: 0 };
    outer.tendon.color.getHSL(o);
    expect(o.h * 360).toBeLessThan(20);
    expect(o.s).toBeGreaterThan(0.4);
  });
});

import { BONE_COLOR } from '../../src/scene/model.ts';
import { fxOf } from '../../src/scene/look.ts';

describe('applyState: selection rim, heat glow, ghosts, bones', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const e = (k: string) => model.entries.find((x) => x.key === k)!;

  it('gives every entry its own fx uniforms', () => {
    expect(fxOf(e('outer:L').belly)).not.toBe(fxOf(e('inner:L').belly));
    expect(fxOf(e('outer:L').belly)).not.toBe(fxOf(e('outer:L').tendon));
  });
  it('rims the selection only, and clears it on deselect', () => {
    applyState(model, catalog, st({ selected: ['inner:L'] }));
    expect(fxOf(e('inner:L').belly).rim.value).toBeGreaterThan(0);
    expect(fxOf(e('outer:L').belly).rim.value).toBe(0);
    applyState(model, catalog, base);
    expect(fxOf(e('inner:L').belly).rim.value).toBe(0);
    expect(e('inner:L').belly.emissive.getHex()).toBe(0);
  });
  it('lit entries glow, ghosts get the silhouette look, bones step back; all undone after', () => {
    applyState(model, catalog, st({ heat: new Map([['inner:L', 1]]) }));
    expect(e('inner:L').belly.emissive.getHex()).not.toBe(0);
    expect(fxOf(e('inner:L').belly).rim.value).toBeGreaterThan(0);
    expect(fxOf(e('outer:L').belly).ghost.value).toBe(1);
    expect(fxOf(e('inner:L').belly).ghost.value).toBe(0);
    expect(model.bone.color.getHex()).not.toBe(BONE_COLOR.getHex());
    applyState(model, catalog, base);
    expect(fxOf(e('outer:L').belly).ghost.value).toBe(0);
    expect(fxOf(e('inner:L').belly).rim.value).toBe(0);
    expect(e('inner:L').belly.emissive.getHex()).toBe(0);
    expect(model.bone.color.getHex()).toBe(BONE_COLOR.getHex());
  });
});
