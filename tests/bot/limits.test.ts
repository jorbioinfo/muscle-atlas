import { describe, expect, it } from 'vitest';
import { localDay, takeSlot, type BotState } from '../../bot/limits.ts';

describe('takeSlot', () => {
  it('allows the 20th video of the day and refuses the 21st', () => {
    let state: BotState = { offset: 7, day: '2026-11-30', count: 0 };
    for (let i = 1; i <= 20; i++) {
      const r = takeSlot(state, '2026-11-30', 20);
      expect(r.ok).toBe(true);
      expect(r.state.count).toBe(i);
      state = r.state;
    }
    const r21 = takeSlot(state, '2026-11-30', 20);
    expect(r21.ok).toBe(false);
    expect(r21.state.count).toBe(20);
  });
  it('resets on the next day', () => {
    const r = takeSlot({ offset: 7, day: '2026-11-30', count: 20 }, '2026-12-01', 20);
    expect(r.ok).toBe(true);
    expect(r.state).toEqual({ offset: 7, day: '2026-12-01', count: 1 });
  });
  it('does not mutate the given state', () => {
    const s: BotState = { offset: 1, day: '2026-11-30', count: 3 };
    takeSlot(s, '2026-11-30', 20);
    expect(s).toEqual({ offset: 1, day: '2026-11-30', count: 3 });
  });
  it('fails closed on a corrupt count', () => {
    expect(takeSlot({ offset: 0, day: '2026-11-30', count: -50 }, '2026-11-30', 20).ok).toBe(false);
    expect(takeSlot({ offset: 0, day: '2026-11-30', count: Number.NaN }, '2026-11-30', 20).ok).toBe(false);
  });
  it('refuses when the limit is not a positive integer', () => {
    expect(takeSlot({ offset: 0, day: '2026-11-30', count: 0 }, '2026-11-30', 0).ok).toBe(false);
    expect(takeSlot({ offset: 0, day: '2026-11-30', count: 0 }, '2026-11-30', Number.NaN).ok).toBe(false);
  });
});

describe('localDay', () => {
  it('is the local YYYY-MM-DD', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 10, 30, 0, 1))).toBe('2026-11-30');
  });
});
