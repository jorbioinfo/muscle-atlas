import { describe, expect, it } from 'vitest';
import { isSide, makeKey, parseKey, SIDES } from '../../src/data/keys.ts';
import { clamp01 } from '../../src/logic/clamp.ts';

describe('keys', () => {
  it('lists the sides in display order', () => {
    expect(SIDES).toEqual(['L', 'R', 'M']);
  });
  it('makes and parses <id>:<Side>', () => {
    expect(makeKey('flexor-digitorum-profundus', 'L')).toBe('flexor-digitorum-profundus:L');
    expect(parseKey('flexor-digitorum-profundus:L')).toEqual({ id: 'flexor-digitorum-profundus', side: 'L' });
  });
  it('parses an unsided key, and keeps a bad suffix visible to isSide', () => {
    expect(parseKey('brachialis')).toEqual({ id: 'brachialis', side: null });
    expect(parseKey('group:arm-flexors')).toEqual({ id: 'group', side: 'arm-flexors' });
    expect(parseKey('brachialis:X')).toEqual({ id: 'brachialis', side: 'X' });
    expect(isSide('X')).toBe(false);
    expect(isSide(null)).toBe(false);
    expect(['L', 'R', 'M'].every(isSide)).toBe(true);
  });
});

describe('clamp01', () => {
  it('clamps to 0..1 and treats NaN and infinities as 0', () => {
    expect([-1, 0, 0.3, 1, 2].map(clamp01)).toEqual([0, 0, 0.3, 1, 1]);
    expect([Number.NaN, Infinity, -Infinity].map(clamp01)).toEqual([0, 0, 0]);
  });
});
