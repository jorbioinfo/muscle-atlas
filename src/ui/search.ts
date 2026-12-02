import type { Catalog } from '../data/types.ts';
import type { UiMotion } from './motion.ts';
import { isTypingTarget, moveIndex, searchRows, selectAllOnPress, type SearchRow } from './search-view.ts';

const SEARCH_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

/**
 * Search box with a result list. ↑/↓ move, Enter picks (the first result when none is
 * highlighted), Esc closes the list; with the list already closed Esc is left to the page
 * (deselect). `/` or ⌘K focuses the box. After a pick, and on a click into the box, the text is
 * selected, so typing the next name replaces the last one.
 */
export function createSearch(el: HTMLElement, catalog: Catalog, motion: UiMotion, onPick: (muscleId: string) => void): () => void {
  el.classList.add('search', 'surface');
  const field = document.createElement('label');
  field.className = 'search-field';
  field.innerHTML = SEARCH_ICON;
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = '搜尋肌肉';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', '搜尋肌肉');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'search-results');
  input.setAttribute('aria-expanded', 'false');
  field.append(input);

  const list = document.createElement('ul');
  list.id = 'search-results';
  list.className = 'search-results';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', '搜尋結果');
  const scroll = document.createElement('div');
  scroll.className = 'search-scroll';
  scroll.append(list);
  const dropdown = document.createElement('div');
  dropdown.className = 'search-dropdown';
  dropdown.append(scroll);
  el.replaceChildren(field, dropdown);
  list.inert = true;

  let rows: SearchRow[] = [];
  let active = -1;
  let open = false;

  function setOpen(next: boolean) {
    open = next;
    el.classList.toggle('is-open', next);
    list.inert = !next;
    if (!next) input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(next && rows.length > 0));
  }

  function setActive(i: number) {
    active = i;
    list.querySelectorAll<HTMLLIElement>('[role="option"]').forEach((li, j) => {
      li.setAttribute('aria-selected', String(j === i));
      if (j === i) li.scrollIntoView({ block: 'nearest' });
    });
    if (i >= 0) input.setAttribute('aria-activedescendant', `search-opt-${i}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function render() {
    const q = input.value;
    rows = searchRows(q, catalog);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    if (!q.trim()) {
      setOpen(false); // keep the outgoing pixels while the dropdown collapses
      return;
    }
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.className = 'search-empty';
      empty.textContent = '找不到';
      replaceRows([empty]);
      setOpen(true);
      return;
    }
    replaceRows(
      rows.map((r, i) => {
        const li = document.createElement('li');
        li.id = `search-opt-${i}`;
        li.className = 'search-opt';
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        const name = document.createElement('span');
        name.className = 'opt-name';
        name.textContent = r.primary;
        const group = document.createElement('span');
        group.className = 'opt-group';
        group.textContent = r.group;
        li.append(name, group);
        if (r.secondary) {
          const en = document.createElement('span');
          en.className = 'opt-en';
          en.lang = 'en';
          en.textContent = r.secondary;
          li.append(en);
        }
        li.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
        li.addEventListener('click', () => pick(i));
        li.addEventListener('pointermove', () => active !== i && setActive(i));
        return li;
      }),
    );
    setOpen(true);
  }

  function replaceRows(items: HTMLLIElement[]) {
    const update = () => list.replaceChildren(...items);
    if (open) motion.swap(list, update, true);
    else update();
  }

  function pick(i: number) {
    const r = rows[i];
    if (!r) return;
    input.value = r.primary;
    input.select(); // the next name typed replaces this one
    setOpen(false);
    onPick(r.id);
  }

  let composing = false;
  input.addEventListener('compositionstart', () => (composing = true));
  input.addEventListener('compositionend', () => (composing = false));

  input.addEventListener('input', render);
  input.addEventListener('focus', () => {
    input.select();
    if (input.value.trim()) render();
  });
  // A press into the box selects the text rather than placing the caret (Chrome would otherwise
  // collapse a select() from focus, or from a pick, as the mouse button comes up). A double click
  // still selects a word, and a press during IME composition is left alone.
  input.addEventListener('mousedown', (e) => {
    if (!selectAllOnPress({ composing, value: input.value, button: e.button, clicks: e.detail })) return;
    e.preventDefault();
    input.focus();
    input.select();
  });
  input.addEventListener('blur', () => setOpen(false));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) render();
      setActive(moveIndex(active, e.key === 'ArrowDown' ? 1 : -1, rows.length));
    } else if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return; // confirming an IME candidate, not a pick
      e.preventDefault();
      if (open) pick(active >= 0 ? active : 0);
    } else if (e.key === 'Escape') {
      if (e.isComposing || e.keyCode === 229) {
        e.stopPropagation(); // cancelling an IME composition must not deselect
        return;
      }
      if (open) {
        e.preventDefault();
        e.stopPropagation(); // first Esc only closes the list; the page never sees it
        setOpen(false);
      }
    }
  });

  function onGlobalKey(e: KeyboardEvent) {
    const typing = isTypingTarget(e.target as HTMLInputElement | null);
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey)) {
      e.preventDefault();
      input.focus();
    }
  }
  window.addEventListener('keydown', onGlobalKey);
  return () => window.removeEventListener('keydown', onGlobalKey);
}
