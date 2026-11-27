import { describe, expect, it, vi } from 'vitest';
import { getState, setState, subscribe } from '../../src/state.ts';

describe('state store', () => {
  it('starts empty and merges patches', () => {
    expect(getState()).toMatchObject({ slider: 0, hovered: null, selected: [], solo: false, heat: null });
    setState({ slider: 0.5 });
    expect(getState().slider).toBe(0.5);
  });
  it('notifies subscribers until unsubscribed', () => {
    const fn = vi.fn();
    const off = subscribe(fn);
    setState({ hovered: 'a:L' });
    expect(fn).toHaveBeenCalledWith(getState());
    off();
    setState({ hovered: null });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
