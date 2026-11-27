import { describe, expect, it } from 'vitest';
import { FADE_WIDTH, isPickable, layerOpacity } from '../../src/logic/layers.ts';

describe('layerOpacity', () => {
  it('shows everything at slider 0', () => {
    expect(layerOpacity(0, 0)).toBe(1);
  });
  it('fades linearly over FADE_WIDTH', () => {
    expect(FADE_WIDTH).toBe(0.25);
    expect(layerOpacity(0, 0.125)).toBeCloseTo(0.5);
    expect(layerOpacity(0, 0.25)).toBeCloseTo(0);
    expect(layerOpacity(0, 1)).toBe(0);
  });
  it('never hides the deepest layer', () => {
    expect(layerOpacity(1, 1)).toBe(1);
  });
  it('leaves layers not yet reached untouched', () => {
    expect(layerOpacity(0.5, 0.4)).toBe(1);
  });
  it('lets no fade run past the end of the slider: at 1 only depth-1 entries remain', () => {
    // 7-layer area: the second-deepest layer (depth 5/6) would still be 33 % opaque at 1 with
    // FADE_WIDTH alone; it fades over the remaining travel instead.
    expect(layerOpacity(5 / 6, 1)).toBe(0);
    expect(layerOpacity(5 / 6, 5 / 6)).toBe(1);
    expect(layerOpacity(5 / 6, 5 / 6 + 1 / 12)).toBeCloseTo(0.5);
    expect(layerOpacity(0.8, 1)).toBe(0); // 6 layers
    expect(layerOpacity(0.8, 0.9)).toBeCloseTo(0.5);
    // layers whose fade already ends by 1 keep FADE_WIDTH
    expect(layerOpacity(0.75, 0.875)).toBeCloseTo(0.5);
    expect(layerOpacity(0.5, 0.625)).toBeCloseTo(0.5);
    expect(layerOpacity(2 / 3, 1)).toBe(0);
  });
  it('is continuous and never rises as the slider moves deeper', () => {
    for (const d of [0, 0.2, 0.5, 2 / 3, 0.75, 0.8, 5 / 6, 0.9, 1]) {
      let prev = 1;
      for (let s = 0; s <= 1.0001; s += 0.005) {
        const o = layerOpacity(d, s);
        expect(o).toBeLessThanOrEqual(prev + 1e-12);
        expect(prev - o).toBeLessThan(0.05 + 1e-9); // no jump larger than a 0.005 step allows at the steepest fade
        prev = o;
      }
    }
  });
  it('clamps out-of-range inputs', () => {
    expect(layerOpacity(0, -3)).toBe(1);
    expect(layerOpacity(0, 5)).toBe(0);
    expect(layerOpacity(-1, 0)).toBe(1);
    expect(layerOpacity(2, 1)).toBe(1);
  });
});

describe('layerOpacity non-finite', () => {
  it('treats NaN/Infinity as 0', () => {
    expect(layerOpacity(NaN, 0)).toBe(1);
    expect(layerOpacity(0, NaN)).toBe(1);
    expect(layerOpacity(NaN, NaN)).toBe(1);
    expect(layerOpacity(0, Infinity)).toBe(1);
  });
});

describe('isPickable', () => {
  it('requires opacity above 0.5', () => {
    expect(isPickable(0.5)).toBe(false);
    expect(isPickable(0.51)).toBe(true);
  });
});
