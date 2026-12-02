import { describe, expect, it } from 'vitest';
import { cameraDuration, easeInOut, easeOut, heatSchedule, IGNITE_MS, progress, TweenValues } from '../../src/logic/motion.ts';

describe('motion timing', () => {
  it('clamps time and maps both curves continuously onto the unit interval', () => {
    expect(progress(90, 100, 120)).toBe(0);
    expect(progress(130, 100, 120)).toBe(0.25);
    expect(progress(221, 100, 120)).toBe(1);
    expect(progress(100, 100, 0)).toBe(1);
    for (const curve of [easeInOut, easeOut]) {
      expect(curve(0)).toBe(0);
      expect(curve(1)).toBe(1);
      expect(curve(0.25)).toBeLessThan(curve(0.5));
      expect(curve(0.5)).toBeLessThan(curve(0.75));
    }
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeOut(0.5)).toBe(0.75);
  });

  it('gives a longer camera move more time, with a cap and no wait for a stationary pose', () => {
    expect(cameraDuration(0, 0, 0, 1)).toBe(0);
    const near = cameraDuration(0.03, 0, 0, 1);
    expect(cameraDuration(0.4, 0, 0, 1)).toBeGreaterThan(near);
    expect(cameraDuration(0, 0.4, 0, 1)).toBeGreaterThan(near);
    expect(cameraDuration(0, 0, Math.PI, 1)).toBeGreaterThan(cameraDuration(0, 0, Math.PI, 0.2));
    expect(cameraDuration(10, 10, Math.PI, 1)).toBe(820);
  });

  it('shares the first beat across tied rows and merged sides, then caps the full arrival', () => {
    const rows = [
      { intensity: 1, keys: ['a:L', 'a:R'] },
      { intensity: 1, keys: ['b:M'] },
      { intensity: 0.5, keys: ['c:R'] },
    ];
    expect([...heatSchedule(rows)]).toEqual([['a:L', 0], ['a:R', 0], ['b:M', 0], ['c:R', 38]]);
    const dense = heatSchedule(Array.from({ length: 200 }, (_, i) => ({ intensity: 1 - i / 200, keys: [String(i)] })));
    expect(dense.get('1')).toBeGreaterThan(0);
    expect(dense.get('199')! + IGNITE_MS).toBeCloseTo(700);
    expect(heatSchedule([]).size).toBe(0);
  });
});

describe('TweenValues', () => {
  const values = (...channels: number[]) => new Float64Array(channels);

  it('holds a delayed beat and repeated destinations keep the original schedule', () => {
    const tween = new TweenValues(values(0, 1));
    tween.retarget(values(1, 0), 138, 120);
    expect(tween.advance(137)).toBe(true);
    expect(tween.value).toEqual(values(0, 1));
    expect(tween.retarget(values(1, 0), 180, 220)).toBe(false);
    tween.advance(198);
    expect(tween.value).toEqual(values(0.75, 0.25));
    expect(tween.advance(258)).toBe(false);
    expect(tween.value).toEqual(values(1, 0));
  });

  it('does not keep a cancelled delay alive when the displayed value is already correct', () => {
    const tween = new TweenValues(values(0));
    tween.retarget(values(1), 100, 120);
    expect(tween.retarget(values(0), 50, 120)).toBe(true);
    expect(tween.advance(60)).toBe(false);
    expect(tween.value[0]).toBe(0);
  });

  it('reverses from the last displayed sample and can finish immediately on a preference change', () => {
    const tween = new TweenValues(values(0));
    tween.retarget(values(1), 0, 120);
    tween.advance(60);
    tween.retarget(values(0), 70, 120);
    tween.advance(70);
    expect(tween.value[0]).toBe(0.75);
    tween.advance(130);
    expect(tween.value[0]).toBe(0.1875);
    expect(tween.retarget(values(0), 130, 0)).toBe(true);
    expect(tween.value[0]).toBe(0);
    expect(tween.active).toBe(false);
    tween.retarget(values(1), 350, 120);
    expect(tween.advance(Infinity)).toBe(false);
    expect(tween.value[0]).toBe(1);
  });
});
