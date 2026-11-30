import type { Catalog, Muscle, Side } from '../data/types.ts';
import { displayName, sideLabel } from '../logic/names.ts';

// The name helpers live in src/logic (the bot uses them too); re-exported so UI imports stay unchanged.
export { displayName, sideLabel };

export interface CardView {
  title: string; // nameZh, or nameEn when there is no Chinese name
  subtitle: string | null; // nameEn under a Chinese title
  side: string | null;
  group: string;
  parts: string[];
  actions: string;
  release: { label: string; text: string }[] | null;
}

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
