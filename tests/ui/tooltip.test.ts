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
