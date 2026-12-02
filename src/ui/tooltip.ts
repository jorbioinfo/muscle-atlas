import type { MeshHit } from '../data/types.ts';
import type { UiMotion } from './motion.ts';
import { displayName } from './card-view.ts';

/** Pure: 「肌肉名」, or 「肌肉名 · 部位名」 when the hovered mesh is a named part. */
export function tooltipLabel(hit: Pick<MeshHit, 'muscle' | 'part'>): string {
  const name = displayName(hit.muscle);
  return hit.part ? `${name} · ${displayName(hit.part)}` : name;
}

export interface Tooltip {
  show(text: string | null): void;
  /** Follows the pointer (client px); the only per-frame DOM write in the UI. */
  move(x: number, y: number): void;
  dispose(): void;
}

const OFFSET_X = 14;
const OFFSET_Y = 18;
const EDGE = 8;

/**
 * Pure: top-left of a `w`×`h` tooltip for a pointer at (x, y) in a `vw`×`vh` viewport. It sits
 * below-right of the pointer, flips to the other side near the right / bottom edge, and is then
 * clamped inside every edge.
 */
export function tooltipPosition(x: number, y: number, w: number, h: number, vw: number, vh: number) {
  const left = x + OFFSET_X + w > vw - EDGE ? x - OFFSET_X - w : x + OFFSET_X;
  const top = y + OFFSET_Y + h > vh - EDGE ? y - OFFSET_Y - h : y + OFFSET_Y;
  const clamp = (v: number, size: number, max: number) => Math.max(EDGE, Math.min(v, max - EDGE - size));
  return { left: clamp(left, w, vw), top: clamp(top, h, vh) };
}

export function createTooltip(motion: UiMotion): Tooltip {
  const tip = document.createElement('div');
  tip.className = 'tip';
  const label = document.createElement('span');
  label.className = 'tip-text';
  tip.append(label);
  tip.setAttribute('aria-hidden', 'true'); // the card and search carry the accessible names
  document.body.append(tip);
  let w = 0;
  let h = 0;
  let x = 0;
  let y = 0;
  let visible = false;

  function place() {
    const { left, top } = tooltipPosition(x, y, w, h, window.innerWidth, window.innerHeight);
    tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }

  return {
    show(text) {
      if (!text) {
        visible = false;
        tip.classList.remove('is-visible');
        return;
      }
      if (label.textContent !== text) {
        const update = () => (label.textContent = text);
        if (visible) motion.swap(label, update);
        else update();
        w = tip.offsetWidth;
        h = tip.offsetHeight;
      }
      visible = true;
      place();
      tip.classList.add('is-visible');
    },
    move(nx, ny) {
      x = nx;
      y = ny;
      if (visible) place();
    },
    dispose() {
      tip.remove();
    },
  };
}
