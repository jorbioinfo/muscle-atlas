import type { Catalog, Muscle } from '../data/types.ts';

/**
 * 不分側；名稱（含部位名、只供搜尋的俗稱 aliases）或代號開頭符合者優先，其次包含者，同級依目錄順序。
 */
export function searchMuscles(query: string, catalog: Catalog, limit = 8): Muscle[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const starts: Muscle[] = [];
  const contains: Muscle[] = [];
  for (const m of catalog.muscles) {
    const names = [m.nameZh, m.nameEn, ...(m.aliases ?? []), ...(m.parts ?? []).flatMap((p) => [p.nameZh, p.nameEn])]
      .filter((n): n is string => !!n)
      .map((n) => n.toLowerCase());
    if (names.some((n) => n.startsWith(q)) || m.id.toLowerCase().startsWith(q)) starts.push(m);
    else if (names.some((n) => n.includes(q)) || m.id.toLowerCase().includes(q)) contains.push(m);
  }
  return [...starts, ...contains].slice(0, Math.max(0, limit));
}
