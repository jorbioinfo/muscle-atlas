import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/data/catalog.ts';
import type { Group, Muscle } from '../../src/data/types.ts';
import { loadCatalog } from '../../src/data/load.ts';
import { searchMuscles } from '../../src/logic/search.ts';

const groups: Group[] = [{ id: 'g', nameZh: '群', actions: '', release: null }];
const base = { kind: 'muscle' as const, group: 'g', region: 'forearm' as const, layer: 1 };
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
  mk('lat', 'Latissimus dorsi', '背闊肌', { aliases: ['闊背肌'] }),
  mk('sheet', 'Plantar aponeurosis', '足底腱膜', { aliases: ['足底筋膜'] }),
  mk('it-tract', 'Iliotibial tract', '髂脛束', { aliases: ['IT band'] }),
  mk('leg', 'Leg thing', '股甲肌'),
  mk('arm', 'Arm thing', '肱甲肌', { aliases: ['甲肌'] }),
];
const cat = buildCatalog(muscles, groups);
const ids = (q: string, limit?: number) => searchMuscles(q, cat, limit).map((m) => m.id);

describe('searchMuscles: aliases (search only)', () => {
  it('finds a muscle by a colloquial alias', () => {
    expect(ids('闊背')).toEqual(['lat']);
    expect(ids('足底筋膜')).toEqual(['sheet']);
    expect(ids('it band')).toEqual(['it-tract']); // case-insensitive like names
  });
  it('ranks an alias prefix with the name prefixes, before mere substrings', () => {
    // '甲肌' is a prefix of arm's alias and only inside the leg muscle's name
    expect(ids('甲肌')).toEqual(['arm', 'leg']);
  });
  it('an alias is never what a search result shows', async () => {
    const { searchRows } = await import('../../src/ui/search-view.ts');
    const [row] = searchRows('闊背肌', cat);
    expect(row).toMatchObject({ id: 'lat', primary: '背闊肌', secondary: 'Latissimus dorsi' });
  });
});

describe('searchMuscles: the real catalog\'s colloquial terms', () => {
  const real = loadCatalog();
  const first = (q: string) => searchMuscles(q, real)[0]?.id;
  it.each([
    ['足底筋膜', 'plantar-aponeurosis'],
    ['足底腱膜', 'plantar-aponeurosis'],
    ['闊背肌', 'latissimus-dorsi'],
    ['阿基里斯腱', 'calcaneal-tendon'],
    ['IT band', 'iliotibial-tract'],
    ['髂脛束', 'iliotibial-tract'],
    ['二頭肌', 'biceps-brachii'],
    ['三頭肌', 'triceps-brachii'],
  ])('%s finds %s first', (q, id) => expect(first(q)).toBe(id));
  it('二頭肌 still lists the thigh muscle too', () => {
    expect(searchMuscles('二頭肌', real).map((m) => m.id)).toContain('biceps-femoris');
  });
});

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
