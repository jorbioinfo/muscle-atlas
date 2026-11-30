import { describe, expect, it } from 'vitest';
import { isSparse, planFrames } from '../../bot/sampling.ts';

function strictlyInside(ts: number[], d: number) {
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!;
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(d);
    if (i > 0) expect(t).toBeGreaterThan(ts[i - 1]!);
  }
}

describe('planFrames', () => {
  it('one frame per second for a 10 s clip', () => {
    const ts = planFrames(10, 40);
    expect(ts).toHaveLength(10);
    strictlyInside(ts, 10);
    expect(ts[0]).toBeCloseTo(0.5);
  });
  it('at least 8 frames for a short clip', () => {
    const ts = planFrames(3, 40);
    expect(ts).toHaveLength(8);
    strictlyInside(ts, 3);
  });
  it('at most maxFrames for a long clip', () => {
    const ts = planFrames(600, 40);
    expect(ts).toHaveLength(40);
    strictlyInside(ts, 600);
  });
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('throws for duration %s', (d) => {
    expect(() => planFrames(d, 40)).toThrow();
  });
  it('throws for a bad maxFrames', () => {
    expect(() => planFrames(10, 0)).toThrow();
    expect(() => planFrames(10, Number.NaN)).toThrow();
  });
});

describe('isSparse', () => {
  it('is true only above three minutes', () => {
    expect(isSparse(181, 40)).toBe(true);
    expect(isSparse(180, 40)).toBe(false);
  });
});
