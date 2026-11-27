import { describe, expect, it } from 'vitest';
import { DRAG_THRESHOLD_PX, idToRgb, isClick, rgbToId } from '../../src/scene/picking.ts';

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
