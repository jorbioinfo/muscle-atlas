import type { Side } from '../data/types.ts';

/** 「左」「右」 for one side, 「左右兩側」 for both; nothing for the midline. */
export function sideLabel(sides: readonly Side[]): string | null {
  const l = sides.includes('L');
  const r = sides.includes('R');
  if (l && r) return '左右兩側';
  if (l) return '左';
  if (r) return '右';
  return null;
}

/** The name shown to people: the Chinese name, or the English one when there is none. */
export const displayName = (n: { nameZh: string | null; nameEn: string }) => n.nameZh ?? n.nameEn;
