import type { Catalog, Muscle, Side } from '../data/types.ts';

export interface CardView {
  title: string; // nameZh, or nameEn when there is no Chinese name
  subtitle: string | null; // nameEn under a Chinese title
  side: string | null;
  group: string;
  parts: string[];
  actions: string;
  release: { label: string; text: string }[] | null;
}

/** 「左」「右」 for one side, 「左右兩側」 for both; nothing for the midline. */
export function sideLabel(sides: readonly Side[]): string | null {
  const l = sides.includes('L');
  const r = sides.includes('R');
  if (l && r) return '左右兩側';
  if (l) return '左';
  if (r) return '右';
  return null;
}

export const displayName = (n: { nameZh: string | null; nameEn: string }) => n.nameZh ?? n.nameEn;

export function groupName(m: Muscle, catalog: Catalog): string {
  return catalog.groups.find((g) => g.id === m.group)?.nameZh ?? '';
}

/** Pure: every string the info card shows for a muscle selected on the given sides. */
export function cardView(m: Muscle, sides: readonly Side[], catalog: Catalog): CardView {
  const info = catalog.infoFor(m);
  const r = info.release;
  const release = r
    ? [
        { label: '伸展', text: r.stretch },
        { label: '按壓', text: r.pressure },
        ...(r.caution ? [{ label: '注意', text: r.caution }] : []),
      ]
    : null;
  return {
    title: displayName(m),
    subtitle: m.nameZh ? m.nameEn : null,
    side: sideLabel(sides),
    group: groupName(m, catalog),
    parts: (m.parts ?? []).map(displayName),
    actions: info.actions,
    release,
  };
}
