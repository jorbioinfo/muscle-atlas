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
