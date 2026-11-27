/** Layer-peel slider: 0 = 淺 (all muscles shown), 1 = 深 (only the deepest layer). */
export interface Slider {
  /** Moves the thumb without reporting a change (the caller already set the state). */
  set(value01: number): void;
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

  const sync = () => {
    const v = Number(input.value);
    input.style.setProperty('--fill', `${v * 100}%`);
    onChange(v);
  };
  input.addEventListener('input', sync);

  el.replaceChildren(shallow, input, deep);
  input.style.setProperty('--fill', `${initial * 100}%`);
  return {
    set(v) {
      input.value = String(v);
      input.style.setProperty('--fill', `${v * 100}%`);
    },
  };
}
