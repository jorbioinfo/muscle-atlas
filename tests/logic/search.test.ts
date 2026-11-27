import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/data/catalog.ts';
import type { Group, Muscle } from '../../src/data/types.ts';
import { searchMuscles } from '../../src/logic/search.ts';

const groups: Group[] = [{ id: 'g', nameZh: '群', actions: '', release: null }];
const base = { kind: 'muscle' as const, group: 'g', region: 'upper-limb' as const, layer: 1 };
const mk = (id: string, nameEn: string, nameZh: string | null, extra: Partial<Muscle> = {}): Muscle => ({
  ...base, id, nameEn, nameZh, meshes: { L: [`${id}.l`], R: [`${id}.r`] }, ...extra,
});
const muscles: Muscle[] = [
  mk('flexor-digitorum-profundus', 'Flexor digitorum profundus', '屈指深肌'),
  mk('flexor-digitorum-superficialis', 'Flexor digitorum superficialis', '屈指淺肌'),
  mk('deep-flexor-thing', 'Deep flexor thing', '深屈肌'),
  mk('no-zh', 'Zeta muscle', null),
  mk('biceps', 'Biceps', '二頭肌', {
    parts: [{ nameEn: 'Long head', nameZh: '長頭', meshes: { L: ['biceps.l'], R: ['biceps.r'] } }],
  }),
];
const cat = buildCatalog(muscles, groups);
const ids = (q: string, limit?: number) => searchMuscles(q, cat, limit).map((m) => m.id);

describe('searchMuscles', () => {
  it('finds by Chinese name', () => {
    expect(ids('屈指').sort()).toEqual(['flexor-digitorum-profundus', 'flexor-digitorum-superficialis']);
  });
  it('is case-insensitive with partial words', () => {
    expect(ids('FLEXOR dig')).toEqual(['flexor-digitorum-profundus', 'flexor-digitorum-superficialis']);
  });
  it('trims whitespace around the query', () => {
    expect(ids('  屈指  ')).toHaveLength(2);
  });
  it('ranks prefix matches before substring matches', () => {
    expect(ids('flexor')).toEqual([
      'flexor-digitorum-profundus', 'flexor-digitorum-superficialis', 'deep-flexor-thing',
    ]);
  });
  it('returns [] for empty, whitespace or no match', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
    expect(ids('zzzz')).toEqual([]);
  });
  it('finds a muscle with null nameZh by English name', () => {
    expect(ids('zeta')).toEqual(['no-zh']);
  });
  it('matches part names', () => {
    expect(ids('長頭')).toEqual(['biceps']);
    expect(ids('long head')).toEqual(['biceps']);
  });
  it('matches the id', () => {
    expect(ids('deep-flexor')).toEqual(['deep-flexor-thing']);
  });
  it('lists each muscle at most once', () => {
    expect(ids('biceps')).toEqual(['biceps']);
  });
  it('treats a negative limit as 0', () => {
    expect(ids('flexor', -1)).toEqual([]);
  });
  it('ranks an id prefix as starts-with', () => {
    const c = buildCatalog([mk('x1', 'Has qq inside', null), mk('qq-id', 'Other', null)], groups);
    expect(searchMuscles('qq', c).map((m) => m.id)).toEqual(['qq-id', 'x1']);
  });
  it('respects limit (default 8)', () => {
    expect(ids('flexor', 2)).toHaveLength(2);
    const many = buildCatalog(Array.from({ length: 12 }, (_, i) => mk(`m${i}`, `Same ${i}`, null)), groups);
    expect(searchMuscles('same', many)).toHaveLength(8);
  });
});
