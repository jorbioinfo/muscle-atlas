import * as THREE from 'three';
import { heatColor } from '../scene/apply.ts';
import type { UiMotion } from './motion.ts';
import type { HeatRow } from './heat-view.ts';

export interface HeatListData {
  title: string;
  rows: HeatRow[];
  schedule: ReadonlyMap<string, number>;
  start: number;
  note: string | null; // 「有 N 個代號無法辨識」
}

export interface HeatList {
  /** Replaces the list content (null = no highlight). */
  set(data: HeatListData | null): void;
  /** Shows or hides the list (it gives way to the card while a muscle is selected). */
  setOpen(open: boolean): void;
  /**
   * Moves keyboard focus back into the list: to the row last picked, or — when the list was
   * replaced meanwhile (a new highlight) — to its first row.
   */
  focusRow(): boolean;
}

const tmp = new THREE.Color();

/** The highlighted muscles, high → low, in the card's place. */
export function createHeatList(
  root: HTMLElement,
  motion: UiMotion,
  on: { pick(row: HeatRow): void; clear(): void },
): HeatList {
  root.classList.add('heat', 'surface');
  const content = document.createElement('div');
  content.className = 'heat-content';
  root.replaceChildren(content);
  let hasData = false;
  let wantOpen = false;
  let picked: HTMLButtonElement | null = null;
  const sync = () => {
    const open = wantOpen && hasData;
    root.inert = !open;
    root.classList.toggle('is-open', open);
  };
  sync();
  const arrivals: Animation[] = [];

  return {
    set(data) {
      hasData = !!data;
      picked = null;
      sync();
      if (!data) {
        for (const effect of arrivals.splice(0)) {
          const target = (effect.effect as KeyframeEffect | null)?.target;
          if (effect.playState !== 'idle' && target instanceof HTMLElement) {
            const frame = getComputedStyle(target);
            target.style.opacity = frame.opacity;
            target.style.transform = frame.transform;
            motion.cancel(effect);
          }
        }
        return;
      }
      const head = document.createElement('header');
      head.className = 'heat-head';
      const titles = document.createElement('div');
      titles.className = 'heat-titles';
      const title = document.createElement('h2');
      title.className = 'heat-title';
      title.textContent = data.title;
      titles.append(title);
      if (data.note) {
        const note = document.createElement('p');
        note.className = 'heat-note';
        note.textContent = data.note;
        titles.append(note);
      }
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'text-btn';
      clear.textContent = '清除';
      clear.addEventListener('click', () => on.clear());
      head.append(titles, clear);

      const list = document.createElement('ol');
      list.className = 'heat-rows';
      for (const row of data.rows) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'heat-row';
        btn.setAttribute('aria-label', `${row.title}${row.side ?? ''}，強度 ${Math.round(row.intensity * 100)}%`);
        const name = document.createElement('span');
        name.className = 'heat-name';
        name.textContent = row.title;
        if (row.side) {
          const tag = document.createElement('span');
          tag.className = 'tag';
          tag.textContent = row.side;
          name.append(tag);
        }
        const bar = document.createElement('span');
        bar.className = 'heat-bar';
        const fill = document.createElement('i');
        fill.style.width = `${Math.max(4, row.intensity * 100)}%`;
        fill.style.background = `#${heatColor(row.intensity, tmp).getHexString()}`;
        bar.append(fill);
        const group = document.createElement('span');
        group.className = 'heat-group';
        group.textContent = row.group;
        btn.append(name, bar, group);
        btn.addEventListener('click', () => {
          picked = btn;
          on.pick(row);
        });
        li.append(btn);
        list.append(li);
      }
      motion.swap(content, () => content.replaceChildren(head, list), true);
      arrivals.splice(0).forEach(motion.cancel);
      const items = list.children;
      data.rows.forEach((row, i) => {
        const item = items[i] as HTMLElement;
        const effect = motion.play(item, [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ], { duration: motion.ignite, delay: data.schedule.get(row.keys[0]!) ?? 0, easing: motion.out, fill: 'backwards' });
        if (effect) {
          effect.startTime = data.start;
          arrivals.push(effect);
        }
      });
      root.scrollTop = 0;
    },
    setOpen(open) {
      wantOpen = open;
      sync();
    },
    focusRow() {
      if (!root.classList.contains('is-open')) return false;
      const row = picked?.isConnected ? picked : root.querySelector<HTMLButtonElement>('.heat-row');
      row?.focus();
      return !!row;
    },
  };
}
