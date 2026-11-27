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
