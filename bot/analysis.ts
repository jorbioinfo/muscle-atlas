import { isSide, parseKey } from '../src/data/keys.ts';
import type { Catalog, Side } from '../src/data/types.ts';
import { resolveHighlight, validateHighlight, type HighlightFile } from '../src/logic/highlight.ts';
import { displayName, sideLabel } from '../src/logic/names.ts';
import type { CheckedAnalysis, RawAnalysis } from './types.ts';

const MAX_PRIORITIES = 5;
const MAX_TITLE = 60; // code points: what the link and the site's list heading carry
const MAX_SUMMARY = 1200;
const MAX_TEXT = 4096; // any model string is cut to this before it is processed at all
const MAX_REASON = 200; // per priority reason and the confidence reason
const MAX_TARGETS = 80; // keeps the link far below Telegram's message limit
const MAX_DROPPED = 20; // entries listed in `dropped`; the rest become one '+N' entry
const MAX_DROPPED_SHOWN = 80;
const FALLBACK_TITLE = '攀岩動作分析';
const CONFIDENCES: readonly RawAnalysis['confidence'][] = ['high', 'medium', 'low'];

// C0/C1 controls, DEL, and bidi embedding/override/isolate marks (they can make a reply read backwards).
const CONTROLS_EXCEPT_NL = /(?![\n])[\p{Cc}\p{Bidi_Control}]/gu;
const NEWLINES = /\r\n?|\n|\p{Zl}|\p{Zp}/gu; // U+2028/2029 count as line breaks
const UNSAFE_IN_LOG = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;

/** At most `max` code points (the last one '…' when cut), never splitting a surrogate pair. Linear in `max`. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s; // UTF-16 length is never below the code point count
  let n = 0;
  let end = 0; // UTF-16 units of the first n code points
  let prev = 0; // ... of the first n - 1
  for (const cp of s) {
    if (n === max) return s.slice(0, prev) + '…';
    prev = end;
    end += cp.length;
    n++;
  }
  return s;
}

/**
 * Model text → plain text: cut to MAX_TEXT first, then control and bidi marks removed, trimmed;
 * newlines kept only when asked. Every step is linear (no regex that backtracks on long runs).
 */
function clean(value: unknown, multiline: boolean): string {
  if (typeof value !== 'string') return '';
  let s = clip(value, MAX_TEXT).replace(NEWLINES, '\n').replace(CONTROLS_EXCEPT_NL, '');
  s = multiline
    ? s.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n')
    : s.replace(/\n/g, ' ');
  return s.trim();
}

/** A rejected key as it may appear in a log: one line, no bidi marks, bounded length. */
function shownKey(key: string): string {
  return clip(key, MAX_DROPPED_SHOWN).replace(UNSAFE_IN_LOG, '?');
}

/** The owner-facing name of a surviving key: catalog Chinese name, with the card's side wording. */
function nameOf(key: string, catalog: Catalog): string | null {
  if (key.startsWith('group:')) {
    const gid = key.slice('group:'.length);
    return catalog.groups.find((g) => g.id === gid)?.nameZh ?? null;
  }
  const { id, side } = parseKey(key);
  const m = catalog.byId(id);
  if (!m) return null;
  const sides: Side[] = side === null ? (['L', 'R', 'M'] as const).filter((s) => m.meshes[s]) : isSide(side) ? [side] : [];
  const label = sideLabel(sides);
  return label ? `${displayName(m)}（${label}）` : displayName(m);
}

/**
 * Pure: Claude's answer checked against the catalog. Values are clamped to 0–1 and rounded to 2
 * decimals; non-finite values and values that end up 0 are dropped; the last valid value of a
 * repeated key wins; keys the catalog does not know (or a side the muscle lacks) are removed; only
 * the MAX_TARGETS highest values are kept. Removed keys are listed in `dropped` (first MAX_DROPPED,
 * then one '+N' entry). Priorities keep only surviving keys (first five, each key once) and carry
 * Chinese names, never ids. Every model string is bounded here (the answer's schema only has
 * anti-DoS bounds): title 60 code points, summary 1200, each reason 200.
 */
export function checkAnalysis(
  raw: RawAnalysis,
  catalog: Catalog,
): CheckedAnalysis | { failed: 'not-climbing' | 'nothing-valid' } {
  if (raw.notClimbing === true) return { failed: 'not-climbing' };

  const values = new Map<string, number>(); // insertion order kept; set() on a repeat = last wins
  const invalid = new Set<string>();
  for (const t of Array.isArray(raw.targets) ? raw.targets : []) {
    if (typeof t !== 'object' || t === null) continue;
    const { key, value } = t as { key?: unknown; value?: unknown };
    if (typeof key !== 'string') continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      invalid.add(key);
      continue;
    }
    const v = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    if (v === 0) continue;
    values.set(key, v);
  }

  // Object.fromEntries defines own properties, so a '__proto__' key stays a plain (unknown) key.
  const candidate = validateHighlight({ version: 1, targets: Object.fromEntries(values) });
  const unknown = new Set(resolveHighlight(candidate, catalog).unknown);
  const valid = [...values].filter(([k]) => !unknown.has(k));

  // The MAX_TARGETS highest values (ties: earlier first), kept in their original order.
  const top = new Set(
    valid
      .map(([k, v], i) => ({ k, v, i }))
      .sort((a, b) => b.v - a.v || a.i - b.i)
      .slice(0, MAX_TARGETS)
      .map((e) => e.k),
  );
  const kept = valid.filter(([k]) => top.has(k));
  const overflow = valid.filter(([k]) => !top.has(k)).map(([k]) => k);

  const removed = [...new Set([...[...invalid].filter((k) => !values.has(k)), ...unknown, ...overflow])];
  const dropped = removed.slice(0, MAX_DROPPED).map(shownKey);
  if (removed.length > MAX_DROPPED) dropped.push(`+${removed.length - MAX_DROPPED}`);
  if (kept.length === 0) return { failed: 'nothing-valid' };

  const keptKeys = new Set(kept.map(([k]) => k));
  const title = clip(clean(raw.title, false), MAX_TITLE) || FALLBACK_TITLE;
  const file: HighlightFile = validateHighlight({ version: 1, title, targets: Object.fromEntries(kept) });

  const priorities: CheckedAnalysis['priorities'] = [];
  const seen = new Set<string>();
  for (const p of Array.isArray(raw.priorities) ? raw.priorities : []) {
    if (priorities.length >= MAX_PRIORITIES) break;
    if (typeof p !== 'object' || p === null) continue;
    const { key, reason } = p as { key?: unknown; reason?: unknown };
    if (typeof key !== 'string' || !keptKeys.has(key) || seen.has(key)) continue;
    const name = nameOf(key, catalog);
    if (name === null) continue;
    seen.add(key);
    priorities.push({ name, reason: clip(clean(reason, false), MAX_REASON) });
  }

  return {
    file,
    title,
    summary: clip(clean(raw.summary, true), MAX_SUMMARY),
    priorities,
    confidence: CONFIDENCES.includes(raw.confidence) ? raw.confidence : 'low',
    confidenceReason: clip(clean(raw.confidenceReason, false), MAX_REASON),
    dropped,
  };
}

const KEY_RULES = [
  '鍵的寫法（只能用下面清單裡的代號，不要自己造）：',
  '- `<代號>`：這條肌肉左右兩側都算',
  '- `<代號>:L` 只算左側、`<代號>:R` 只算右側（標「正中」的肌肉不分左右，只能寫 `<代號>`）',
  '- `group:<肌群代號>`：整個肌群',
  '- 同一條肌肉同時有肌群鍵和個別鍵時，以個別鍵為準；單側鍵又優先於兩側鍵',
  '- 值是 0 到 1 的出力強度，沒用到的肌肉不要列',
];

/** The catalog as the prompt lists it: each `group:<id> <nameZh>` line, then its muscles, plus the key rules. */
export function catalogPromptList(catalog: Catalog): string {
  const lines = [...KEY_RULES, ''];
  for (const g of catalog.groups) {
    lines.push(`group:${g.id} ${g.nameZh}`);
    for (const m of catalog.muscles) {
      if (m.group !== g.id) continue;
      const midline = !m.meshes.L && !m.meshes.R;
      lines.push(`${m.id} ${displayName(m)}${midline ? '（正中，不分左右）' : ''}`);
    }
  }
  return lines.join('\n');
}
