import { isSide, parseKey } from '../data/keys.ts';
import type { Catalog, Muscle, Side } from '../data/types.ts';
import { cardView } from './card-view.ts';
import type { UiMotion } from './motion.ts';

export interface Card {
  /** One state key, the selection's keys (all of one muscle), or null to close. */
  show(key: string | readonly string[] | null): void;
  setSolo(on: boolean): void;
  /** While a highlight list exists, closing the card means going back to it. */
  setReturn(on: boolean): void;
  /** Moves keyboard focus into the open card (its close / 「‹ 清單」 button). */
  focus(): void;
}

const CLOSE_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function section(title: string, ...body: HTMLElement[]) {
  const s = el('section', 'card-section');
  s.append(el('h3', 'card-h', title), ...body);
  return s;
}

/** Info card for the selected muscle. Renders only when the selection changes. */
export function createCard(
  root: HTMLElement,
  catalog: Catalog,
  motion: UiMotion,
  on: { solo(on: boolean): void; close(): void },
): Card {
  root.classList.add('card', 'surface');
  // The header lives as long as the card: only the title is a live region, so a new selection
  // announces its name, not the whole card.
  const head = el('header', 'card-head');
  const titles = el('div', 'card-titles');
  const title = el('h2', 'card-title');
  title.setAttribute('aria-live', 'polite');
  title.setAttribute('aria-atomic', 'true');
  const sub = el('p', 'card-sub');
  sub.lang = 'en';
  titles.append(title, sub);
  head.append(titles);
  const content = el('div', 'card-content');
  content.append(head);
  root.replaceChildren(content); // attach the live region before it changes
  root.inert = true;
  let closeBtn: HTMLButtonElement | null = null;
  let shown = '';
  let solo = false;
  let soloBtn: HTMLButtonElement | null = null;
  let returnMode = false;
  let current: { m: Muscle; sides: Side[] } | null = null;

  function makeClose() {
    const b = el('button', returnMode ? 'back-btn' : 'icon-btn');
    b.type = 'button';
    if (returnMode) {
      b.textContent = '‹ 清單';
      b.setAttribute('aria-label', '返回清單');
    } else {
      b.innerHTML = CLOSE_ICON;
      b.setAttribute('aria-label', '關閉');
    }
    b.addEventListener('click', () => on.close());
    return b;
  }

  const syncSolo = () => {
    soloBtn?.setAttribute('aria-pressed', String(solo));
  };

  function render(m: Muscle, sides: Side[]) {
    const update = () => renderContent(m, sides);
    if (root.classList.contains('is-open')) motion.swap(content, update, true);
    else update();
  }

  function renderContent(m: Muscle, sides: Side[]) {
    current = { m, sides };
    const v = cardView(m, sides, catalog);

    title.textContent = v.title;
    title.lang = m.nameZh ? 'zh-Hant-TW' : 'en';
    sub.textContent = v.subtitle ?? '';
    sub.hidden = !v.subtitle;
    // 「‹ 清單」 sits above the title, away from the list's 「清除」 that appears in its place.
    const closeFocused = document.activeElement === closeBtn;
    const soloFocused = document.activeElement === soloBtn;
    closeBtn?.remove();
    closeBtn = makeClose();
    if (returnMode) titles.prepend(closeBtn);
    else head.append(closeBtn);
    if (closeFocused) closeBtn.focus({ preventScroll: true });

    const meta = el('div', 'card-meta');
    const metaText = el('div', 'card-meta-text');
    if (v.side) metaText.append(el('span', 'tag', v.side));
    metaText.append(el('span', 'card-group', v.group));
    soloBtn = el('button', 'toggle', '只看這條');
    soloBtn.type = 'button';
    soloBtn.addEventListener('click', () => on.solo(!solo));
    syncSolo();
    meta.append(metaText, soloBtn);

    const body = el('div', 'card-body');
    if (v.parts.length) {
      const list = el('ul', 'chips');
      for (const p of v.parts) list.append(el('li', 'chip', p));
      body.append(section('部位', list));
    }
    if (v.actions) body.append(section('動作', el('p', 'card-text', v.actions)));
    if (v.release) {
      const dl = el('dl', 'release');
      for (const r of v.release) {
        const row = el('div', r.label === '注意' ? 'release-row is-caution' : 'release-row');
        row.append(el('dt', '', r.label), el('dd', 'card-text', r.text));
        dl.append(row);
      }
      body.append(section('放鬆', dl), el('p', 'disclaimer', '一般保健資訊，非醫療建議'));
    }

    // Keep the header (and its live title) attached; swap only what follows it.
    while (head.nextSibling) head.nextSibling.remove();
    content.append(meta, body);
    if (soloFocused) soloBtn.focus({ preventScroll: true });
    root.scrollTop = 0;
  }

  return {
    show(key) {
      const keys = key === null ? [] : typeof key === 'string' ? [key] : [...key];
      const sig = keys.join('|');
      if (sig === shown) return;
      shown = sig;
      const id = keys[0] === undefined ? undefined : parseKey(keys[0]).id;
      const m = id ? catalog.byId(id) : undefined;
      if (!m) {
        root.inert = true;
        root.classList.remove('is-open'); // fades out with its last content; CSS hides it after
        return;
      }
      const wasOpen = root.classList.contains('is-open');
      const sides = keys.map((k) => parseKey(k).side).filter(isSide);
      root.inert = false;
      root.classList.add('is-open');
      if (wasOpen) render(m, sides);
      else renderContent(m, sides);
    },
    setSolo(next) {
      solo = next;
      syncSolo();
    },
    setReturn(next) {
      if (next === returnMode) return;
      returnMode = next;
      if (current && root.classList.contains('is-open')) render(current.m, current.sides);
    },
    focus() {
      if (root.classList.contains('is-open')) closeBtn?.focus();
    },
  };
}
