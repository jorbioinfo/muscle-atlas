import type { Catalog } from '../data/types.ts';
import { searchMuscles } from '../logic/search.ts';
import { displayName, groupName } from './card-view.ts';

export interface SearchRow {
  id: string;
  primary: string;
  secondary: string | null;
  group: string;
}

export function searchRows(query: string, catalog: Catalog, limit = 8): SearchRow[] {
  return searchMuscles(query, catalog, limit).map((m) => ({
    id: m.id,
    primary: displayName(m),
    secondary: m.nameZh ? m.nameEn : null,
    group: groupName(m, catalog),
  }));
}

/** Keyboard highlight movement in a list of `count` items; -1 = nothing highlighted. Wraps. */
export function moveIndex(current: number, delta: 1 | -1, count: number): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return delta > 0 ? 0 : count - 1;
  return (current + delta + count) % count;
}

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);

/** Pure: whether a key press on `t` is text entry (so `/` must type, not jump to search). */
export function isTypingTarget(
  t: { tagName: string; isContentEditable?: boolean; type?: string } | null,
): boolean {
  if (!t) return false;
  if (t.isContentEditable) return true;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((t.type ?? 'text').toLowerCase());
}

/**
 * Pure: whether a mouse press in the search box should select its whole text instead of placing
 * the caret, so the next name typed replaces the last one. Only a plain primary single click on
 * some text, and never while an IME composition is in progress (that would break it).
 */
export function selectAllOnPress(p: { composing: boolean; value: string; button: number; clicks: number }): boolean {
  return !p.composing && p.value.length > 0 && p.button === 0 && p.clicks <= 1;
}
