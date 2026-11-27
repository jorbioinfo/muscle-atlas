import { describe, expect, it } from 'vitest';
import { KEY_STEP, keyStepValue, PAGE_STEP } from '../../src/ui/slider.ts';

describe('keyStepValue', () => {
  it('moves 0.02 per arrow press, Right/Up deeper', () => {
    expect(KEY_STEP).toBe(0.02);
    expect(keyStepValue('ArrowRight', 0.5)).toBe(0.52);
    expect(keyStepValue('ArrowUp', 0.5)).toBe(0.52);
    expect(keyStepValue('ArrowLeft', 0.5)).toBe(0.48);
    expect(keyStepValue('ArrowDown', 0.5)).toBe(0.48);
  });
  it('moves 0.1 per PageUp/PageDown', () => {
    expect(PAGE_STEP).toBe(0.1);
    expect(keyStepValue('PageUp', 0.3)).toBe(0.4);
    expect(keyStepValue('PageDown', 0.3)).toBe(0.2);
  });
  it('clamps to 0–1 and stays on the 0.001 step (no float drift after many presses)', () => {
    expect(keyStepValue('ArrowRight', 0.99)).toBe(1);
    expect(keyStepValue('PageDown', 0.05)).toBe(0);
    let v = 0;
    for (let i = 0; i < 7; i++) v = keyStepValue('ArrowRight', v)!;
    expect(v).toBe(0.14);
    expect(keyStepValue('ArrowRight', 0.0005)).toBe(0.021);
  });
  it('leaves Home/End and other keys to the browser', () => {
    expect(keyStepValue('Home', 0.5)).toBeNull();
    expect(keyStepValue('End', 0.5)).toBeNull();
    expect(keyStepValue('Tab', 0.5)).toBeNull();
    expect(keyStepValue('constructor', 0.5)).toBeNull();
  });
});
