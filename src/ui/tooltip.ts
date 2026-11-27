import type { MeshHit } from '../data/types.ts';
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

export function createTooltip(): Tooltip {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true'); // the card and search carry the accessible names
  document.body.append(tip);
  let w = 0;
  let h = 0;
  let x = 0;
  let y = 0;
  let visible = false;

  function place() {
    // Flip to the other side of the pointer near the right / bottom edge.
    const left = x + OFFSET_X + w > window.innerWidth - 8 ? x - OFFSET_X - w : x + OFFSET_X;
    const top = y + OFFSET_Y + h > window.innerHeight - 8 ? y - OFFSET_Y - h : y + OFFSET_Y;
    tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }

  return {
    show(text) {
      if (!text) {
        visible = false;
        tip.classList.remove('is-visible');
        return;
      }
      if (tip.textContent !== text) {
        tip.textContent = text;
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
