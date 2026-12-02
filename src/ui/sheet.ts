import type { UiMotion } from './motion.ts';

/**
 * Phone bottom sheet (viewport ≤ 480 px): the info card and the highlight list live in one sheet
 * under a bar. Wider than that the sheet's elements are `display: contents` and the bar is hidden,
 * so the card and list keep their desktop places; the state below is then never seen.
 */
export type SheetState = 'closed' | 'peek' | 'open';
export type SheetEvent = 'toggle' | 'content' | 'empty';

/**
 * Pure: `content` (a card or highlight list appears) → peek unless already open; `toggle` flips
 * peek ↔ open; `empty` → closed.
 */
export function nextSheetState(state: SheetState, event: SheetEvent): SheetState {
  if (event === 'empty') return 'closed';
  if (event === 'content') return state === 'open' ? 'open' : 'peek';
  if (state === 'peek') return 'open';
  if (state === 'open') return 'peek';
  return state;
}

/** Pure: the bar text: the selected muscle's name, or the analysis title with how many rows it lights. */
export function sheetLabel(content: { muscle: string | null; heat: { title: string; count: number } | null }): string | null {
  if (content.muscle) return content.muscle;
  if (content.heat) return `${content.heat.title} · 亮起 ${content.heat.count} 條`;
  return null;
}

export interface Sheet {
  /** The bar text for what the sheet holds, or null when it holds nothing. */
  set(label: string | null): void;
  open(): void;
  /** Measures the open body's current size before changing which panel it holds. */
  resize(update: () => void): void;
  dispose(): void;
}

const CHEVRON =
  '<svg class="sheet-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function createSheet(root: HTMLElement, bar: HTMLButtonElement, motion: UiMotion): Sheet {
  const phone = window.matchMedia('(max-width: 480px)');
  const body = root.querySelector<HTMLElement>('.sheet-body')!;
  let state: SheetState = 'closed';
  const label = document.createElement('span');
  label.className = 'sheet-label';
  label.setAttribute('aria-live', 'polite');
  bar.replaceChildren(label);
  bar.insertAdjacentHTML('beforeend', CHEVRON);

  const render = () => {
    root.dataset.state = state;
    bar.setAttribute('aria-expanded', String(state === 'open'));
    bar.inert = state === 'closed';
    body.inert = phone.matches && state !== 'open';
  };
  const apply = (event: SheetEvent) => {
    const next = nextSheetState(state, event);
    if (next === state) return;
    state = next;
    render();
  };
  const resize = (update: () => void) => {
    if (phone.matches) motion.resize(body, update);
    else update();
  };
  const onBar = () => resize(() => apply('toggle'));
  bar.addEventListener('click', onBar);
  phone.addEventListener('change', render);
  render();

  return {
    set(text) {
      if (text === null) return apply('empty');
      if (label.textContent !== text) {
        const update = () => (label.textContent = text);
        if (state === 'closed') update();
        else motion.swap(label, update);
      }
      apply('content');
    },
    open() {
      if (state === 'peek') onBar();
    },
    resize,
    dispose() {
      bar.removeEventListener('click', onBar);
      phone.removeEventListener('change', render);
      state = 'closed';
      render();
      bar.replaceChildren();
    },
  };
}
