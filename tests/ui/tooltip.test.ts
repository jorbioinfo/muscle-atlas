import { describe, expect, it } from 'vitest';
import { tooltipLabel } from '../../src/ui/tooltip.ts';
import { uiCatalog } from './fixture.ts';

const catalog = uiCatalog();

describe('tooltipLabel', () => {
  it('shows the muscle name', () => {
    expect(tooltipLabel(catalog.byMesh('m:FDP.l')!)).toBe('屈指深肌');
    expect(tooltipLabel(catalog.byMesh('m:Procerus')!)).toBe('Procerus');
  });
  it('adds the hovered part verbatim', () => {
    expect(tooltipLabel(catalog.byMesh('m:Desc.r')!)).toBe('斜方肌 · 斜方肌降部（上斜方肌）');
    expect(tooltipLabel(catalog.byMesh('m:Asc.l')!)).toBe('斜方肌 · Ascending part of trapezius muscle');
  });
});

import { tooltipPosition } from '../../src/ui/tooltip.ts';

describe('tooltipPosition', () => {
  it('sits below-right of the pointer', () => {
    expect(tooltipPosition(100, 100, 80, 24, 1000, 800)).toEqual({ left: 114, top: 118 });
  });
  it('flips near the right and bottom edges', () => {
    expect(tooltipPosition(990, 790, 80, 24, 1000, 800)).toEqual({ left: 896, top: 748 });
  });
  it('clamps at the left and top edges too', () => {
    // A wide tip flipped left near a small viewport's right edge would leave the screen on the left.
    expect(tooltipPosition(150, 5, 300, 24, 320, 40).left).toBe(8);
    expect(tooltipPosition(150, 30, 100, 24, 320, 40).top).toBe(8);
  });
});
