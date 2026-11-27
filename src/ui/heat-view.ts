import type { Catalog } from '../data/types.ts';
import { parseHighlightFile, type HighlightFile, type ResolvedHighlight } from '../logic/highlight.ts';
import { displayName, groupName } from './card-view.ts';

export interface HeatRow {
  muscleId: string;
  /** State keys this row selects: both sides when merged, otherwise one. */
  keys: string[];
  /** 「左」/「右」 for a single side; null when merged or midline. */
  side: '左' | '右' | null;
  intensity: number;
  title: string;
  group: string;
}

const NAME_RE = /^[A-Za-z0-9_-]+$/;

/** `?highlight=<name>`: letters, digits, hyphen and underscore only — nothing that could form a path. */
export function isValidHighlightName(name: string): boolean {
  return NAME_RE.test(name);
}

/**
 * Pure: one row per highlighted muscle, high → low intensity (catalog order on ties). Left and
 * right merge into one row when their intensities are equal, otherwise each side is its own row.
 */
export function heatRows(resolved: ResolvedHighlight, catalog: Catalog): HeatRow[] {
  const rows: HeatRow[] = [];
  catalog.muscles.forEach((m) => {
    const at = (side: 'L' | 'R' | 'M') => resolved.intensities.get(`${m.id}:${side}`);
    const base = { muscleId: m.id, title: displayName(m), group: groupName(m, catalog) };
    const l = at('L');
    const r = at('R');
    const mid = at('M');
    if (mid !== undefined) rows.push({ ...base, keys: [`${m.id}:M`], side: null, intensity: mid });
    if (l !== undefined && r !== undefined && l === r) {
      rows.push({ ...base, keys: [`${m.id}:L`, `${m.id}:R`], side: null, intensity: l });
      return;
    }
    if (l !== undefined) rows.push({ ...base, keys: [`${m.id}:L`], side: '左', intensity: l });
    if (r !== undefined) rows.push({ ...base, keys: [`${m.id}:R`], side: '右', intensity: r });
  });
  // Array.prototype.sort is stable: equal intensities keep catalog (and left-before-right) order.
  return rows.sort((a, b) => b.intensity - a.intensity);
}

/**
 * Pure: an intensity of 0 means "not involved", so it is neither lit nor listed. Returns the
 * resolution without those entries (the unknown keys are kept as they are).
 */
export function dropUninvolved(resolved: ResolvedHighlight): ResolvedHighlight {
  const intensities = new Map([...resolved.intensities].filter(([, v]) => v > 0));
  return { intensities, unknown: resolved.unknown };
}

export function unknownNote(resolved: ResolvedHighlight): string | null {
  return resolved.unknown.length ? `有 ${resolved.unknown.length} 個代號無法辨識` : null;
}

/** Validates a caller-supplied object with exactly the file parser's rules (and messages). */
export function validateHighlight(obj: unknown): HighlightFile {
  let text: string | undefined;
  try {
    text = JSON.stringify(obj);
  } catch {
    throw new Error('亮起資料無法讀取');
  }
  return parseHighlightFile(text ?? '');
}

/**
 * Turns a fetched `highlights/<name>.json` response into a file, or throws a one-line message.
 * The Vite dev server answers unknown paths with index.html (HTTP 200): an HTML body means
 * "not found", not a JSON syntax error.
 */
export function readHighlightResponse(
  res: { ok: boolean; status: number; contentType: string; text: string },
  name: string,
): HighlightFile {
  const missing = `找不到亮起檔案：${name}.json`;
  if (!res.ok) throw new Error(missing);
  if (res.contentType.includes('text/html') || res.text.trimStart().startsWith('<')) throw new Error(missing);
  return parseHighlightFile(res.text);
}
