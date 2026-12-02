/** Layer-peel slider: 0 = 淺 (all muscles shown), 1 = 深 (only the deepest layer). */
export interface Slider {
  /** Moves the thumb without reporting a change (the caller already set the state). */
  set(value01: number): void;
}

/** Keyboard steps: the fine `step` is for pointer dragging; one key press moves a visible amount. */
export const KEY_STEP = 0.02;
export const PAGE_STEP = 0.1;

const KEY_DELTAS = new Map<string, number>([
  ['ArrowRight', KEY_STEP],
  ['ArrowUp', KEY_STEP],
  ['ArrowLeft', -KEY_STEP],
  ['ArrowDown', -KEY_STEP],
  ['PageUp', PAGE_STEP],
  ['PageDown', -PAGE_STEP],
]);

/**
 * Pure: the value after pressing `key` on the slider at `value`, or null for keys left to the
 * browser (Home/End and everything else). Arrows move KEY_STEP (Right/Up deeper), PageUp/PageDown
 * PAGE_STEP, clamped to 0–1 and rounded to the 0.001 step.
 */
export function keyStepValue(key: string, value: number): number | null {
  const delta = KEY_DELTAS.get(key);
  if (delta === undefined) return null;
  return Math.round(Math.min(1, Math.max(0, value + delta)) * 1000) / 1000;
}

export function createSlider(el: HTMLElement, onChange: (value01: number) => void, initial = 0): Slider {
  el.classList.add('peel');
  const shallow = document.createElement('span');
  shallow.className = 'peel-label';
  shallow.textContent = '淺';
  const deep = document.createElement('span');
  deep.className = 'peel-label';
  deep.textContent = '深';

  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = '1';
  input.step = '0.001';
  input.value = String(initial);
  input.setAttribute('aria-label', '肌肉層次（淺到深）');

  const control = document.createElement('span');
  control.className = 'peel-control';
  const track = document.createElement('span');
  track.className = 'peel-track';
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('span');
  thumb.className = 'peel-thumb';
  track.append(thumb);
  control.append(input, track);

  function paint() {
    const v = Number(input.value);
    control.style.setProperty('--peel-value', String(v));
    return v;
  }
  const sync = () => onChange(paint());
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = keyStepValue(e.key, Number(input.value));
    if (next === null) return;
    e.preventDefault(); // the native step (0.001) would barely move
    input.value = String(next);
    sync();
  });

  el.replaceChildren(shallow, control, deep);
  paint();
  return {
    set(v) {
      input.value = String(v);
      paint();
    },
  };
}
