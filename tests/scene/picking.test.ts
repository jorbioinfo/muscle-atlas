import { describe, expect, it } from 'vitest';
import { DRAG_THRESHOLD_PX, hoversWith, idToRgb, isClick, rgbToId, TOUCH_TAP_THRESHOLD_PX } from '../../src/scene/picking.ts';

describe('isClick', () => {
  it('treats movement up to 4 px as a click', () => {
    expect(DRAG_THRESHOLD_PX).toBe(4);
    expect(isClick({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(true);
    expect(isClick({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
  });
  it('treats more than 4 px as a drag', () => {
    expect(isClick({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(false);
    expect(isClick({ x: 0, y: 0 }, { x: 0, y: -5 })).toBe(false);
  });
  it('gives a finger tap up to 10 px of wobble', () => {
    expect(TOUCH_TAP_THRESHOLD_PX).toBe(10);
    expect(isClick({ x: 0, y: 0 }, { x: 6, y: 8 }, 'touch')).toBe(true);
    expect(isClick({ x: 0, y: 0 }, { x: 0, y: 11 }, 'touch')).toBe(false);
    expect(isClick({ x: 0, y: 0 }, { x: 6, y: 8 }, 'mouse')).toBe(false);
    expect(isClick({ x: 0, y: 0 }, { x: 6, y: 8 }, 'pen')).toBe(false);
  });
});

describe('hoversWith', () => {
  it('lets a mouse or pen hover, never a finger', () => {
    expect(hoversWith('mouse')).toBe(true);
    expect(hoversWith('pen')).toBe(true);
    expect(hoversWith('touch')).toBe(false);
  });
});

describe('pick id encoding', () => {
  it('round-trips ids through rgb bytes', () => {
    for (const id of [1, 255, 256, 1000, 65535, 0xfffffe]) {
      const [r, g, b] = idToRgb(id);
      expect(rgbToId(r, g, b)).toBe(id);
    }
  });
  it('reserves 0 for background', () => {
    expect(idToRgb(0)).toEqual([0, 0, 0]);
    expect(rgbToId(0, 0, 0)).toBe(0);
  });
});

import * as THREE from 'three';
import { preparePickPass } from '../../src/scene/picking.ts';
import { applyState, type VisualState } from '../../src/scene/apply.ts';
import { buildModel } from '../../src/scene/model.ts';
import { fixtureCatalog, fixtureScene } from './fixture.ts';

describe('preparePickPass', () => {
  const catalog = fixtureCatalog();
  const model = buildModel(fixtureScene(), catalog);
  const pickMats = model.entries.map(() => new THREE.MeshBasicMaterial());
  const occluder = new THREE.MeshBasicMaterial();
  const state: VisualState = { slider: 0.15, hovered: null, selected: [], solo: false, heat: null };
  const entry = (k: string) => model.entries.find((e) => e.key === k)!;

  it('draws only pickable muscles with their id material, bones as occluders, no depth twins', () => {
    applyState(model, catalog, state); // outer (depth 0) at opacity 0.4: visible but not pickable
    const outer = entry('outer:L');
    expect(outer.meshes[0]!.visible).toBe(true);
    expect(outer.proxies[0]!.visible).toBe(true);

    const restore = preparePickPass(model, catalog, state, pickMats, occluder);
    expect(outer.meshes.every((m) => !m.visible)).toBe(true);
    expect(outer.proxies.every((p) => !p.visible)).toBe(true);
    const inner = entry('inner:L');
    const i = model.entries.indexOf(inner);
    expect(inner.meshes[0]!.visible).toBe(true);
    expect(inner.meshes[0]!.material).toBe(pickMats[i]);
    expect(model.occluders[0]!.material).toBe(occluder);

    restore();
    expect(outer.meshes.every((m) => m.visible)).toBe(true);
    expect(outer.proxies.every((p) => p.visible)).toBe(true);
    expect(outer.meshes[0]!.material).toBe(outer.belly);
    expect(inner.meshes[0]!.material).toBe(inner.belly);
    expect(model.occluders[0]!.material).not.toBe(occluder);
  });
});

describe('isClick modifiers', () => {
  it('is exported alongside a primary-click predicate', async () => {
    const { isPickClick } = await import('../../src/scene/picking.ts');
    const ev = (o: Partial<PointerEvent>) => ({ button: 0, isPrimary: true, ctrlKey: false, metaKey: false, shiftKey: false, ...o });
    expect(isPickClick(ev({}))).toBe(true);
    expect(isPickClick(ev({ ctrlKey: true }))).toBe(false);
    expect(isPickClick(ev({ metaKey: true }))).toBe(false);
    expect(isPickClick(ev({ shiftKey: true }))).toBe(false);
    expect(isPickClick(ev({ button: 2 }))).toBe(false);
    expect(isPickClick(ev({ isPrimary: false }))).toBe(false);
  });
});
