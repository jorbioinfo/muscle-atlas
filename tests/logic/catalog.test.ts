import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/data/catalog.ts';
import type { Group, Muscle } from '../../src/data/types.ts';

const groupRelease = { stretch: '群組伸展', pressure: '群組按壓' };
const groups: Group[] = [
  { id: 'g1', nameZh: '群組一', actions: '群組動作', release: groupRelease },
  { id: 'g-null', nameZh: '不放鬆的群組', actions: '小肌肉動作', release: null },
];

const base = { kind: 'muscle' as const, group: 'g1', region: 'forearm' as const };
const muscles: Muscle[] = [
  { ...base, id: 'a', nameEn: 'A muscle', nameZh: '甲肌', layer: 1,
    meshes: { L: ['m:A muscle.l'], R: ['m:A muscle.r'] },
    actions: '甲的動作', release: { stretch: '甲伸展', pressure: '甲按壓', caution: '小心' } },
  { ...base, id: 'b', nameEn: 'B muscle', nameZh: null, layer: 2,
    meshes: { L: ['m:Head one of B.l', 'm:Head two of B.l'], R: ['m:Head one of B.r', 'm:Head two of B.r'] },
    parts: [
      { nameEn: 'Head one of B', nameZh: 'B 一頭', meshes: { L: ['m:Head one of B.l'], R: ['m:Head one of B.r'] } },
      { nameEn: 'Head two of B', nameZh: null, meshes: { L: ['m:Head two of B.l'], R: ['m:Head two of B.r'] } },
    ],
    actions: '乙的動作' },
  { ...base, id: 'c', nameEn: 'C muscle', nameZh: '丙肌', layer: 3, meshes: { L: ['m:C.l'], R: ['m:C.r'] } },
  { ...base, id: 'd', nameEn: 'D muscle', nameZh: '丁肌', layer: 4, meshes: { L: ['m:D.l'], R: ['m:D.r'] } },
  { ...base, id: 'mid', nameEn: 'Mid', nameZh: '正中', kind: 'connective', group: 'g-null',
    region: 'chest-abdomen', layer: 1, meshes: { M: ['m:Mid'] } },
];

describe('buildCatalog', () => {
  const cat = buildCatalog(muscles, groups);

  it('exposes muscles and groups', () => {
    expect(cat.muscles).toHaveLength(5);
    expect(cat.groups).toHaveLength(2);
  });

  it('byId finds known ids and returns undefined for unknown', () => {
    expect(cat.byId('c')?.nameEn).toBe('C muscle');
    expect(cat.byId('nope')).toBeUndefined();
  });

  describe('depthOf', () => {
    it('maps layers 1..4 to 0, 1/3, 2/3, 1', () => {
      expect(cat.depthOf(cat.byId('a')!)).toBe(0);
      expect(cat.depthOf(cat.byId('b')!)).toBeCloseTo(1 / 3);
      expect(cat.depthOf(cat.byId('c')!)).toBeCloseTo(2 / 3);
      expect(cat.depthOf(cat.byId('d')!)).toBe(1);
    });
    it('maps layers 1/2/3 to 0 / 0.5 / 1', () => {
      const c3 = buildCatalog(muscles.filter((m) => m.id !== 'd'), groups);
      expect(c3.depthOf(c3.byId('a')!)).toBe(0);
      expect(c3.depthOf(c3.byId('b')!)).toBe(0.5);
      expect(c3.depthOf(c3.byId('c')!)).toBe(1);
    });
    it('returns 1 when the area has only one layer', () => {
      expect(cat.depthOf(cat.byId('mid')!)).toBe(1);
    });
    it('returns 1 for a floor entry (it never fades), whatever its layer', () => {
      const floored = muscles.map((m) => (m.id === 'b' ? { ...m, floor: true } : m));
      const cf = buildCatalog(floored, groups);
      expect(cf.depthOf(cf.byId('b')!)).toBe(1);
      expect(cf.depthOf(cf.byId('a')!)).toBe(0); // the others keep the layer rule
      expect(cf.depthOf(cf.byId('c')!)).toBeCloseTo(2 / 3);
    });
  });

  describe('revealOf', () => {
    it('is the layer-based depth, for floor and non-floor entries alike', () => {
      const floored = muscles.map((m) => (m.id === 'b' ? { ...m, floor: true } : m));
      const cf = buildCatalog(floored, groups);
      expect(cf.revealOf(cf.byId('b')!)).toBeCloseTo(1 / 3); // the slider position that just uncovers it
      expect(cf.revealOf(cf.byId('a')!)).toBe(0);
      expect(cf.revealOf(cf.byId('d')!)).toBe(1);
      expect(cf.revealOf(cf.byId('mid')!)).toBe(1);
    });
    it('equals depthOf for every non-floor entry', () => {
      for (const m of cat.muscles) expect(cat.revealOf(m)).toBe(cat.depthOf(m));
    });
  });

  describe('byMesh', () => {
    it('returns muscle and side for a plain mesh', () => {
      const hit = cat.byMesh('m:A muscle.r');
      expect(hit?.muscle.id).toBe('a');
      expect(hit?.side).toBe('R');
      expect(hit?.part).toBeUndefined();
    });
    it('returns side M for midline meshes', () => {
      expect(cat.byMesh('m:Mid')).toMatchObject({ side: 'M', muscle: { id: 'mid' } });
    });
    it('returns the part under the cursor for split muscles', () => {
      const hit = cat.byMesh('m:Head two of B.l');
      expect(hit?.muscle.id).toBe('b');
      expect(hit?.side).toBe('L');
      expect(hit?.part).toEqual({ nameEn: 'Head two of B', nameZh: null });
      expect(cat.byMesh('m:Head one of B.r')?.part).toEqual({ nameEn: 'Head one of B', nameZh: 'B 一頭' });
    });
    it('returns undefined for unknown names', () => {
      expect(cat.byMesh('m:xxx')).toBeUndefined();
      expect(cat.byMesh('A muscle.l')).toBeUndefined();
    });
  });

  describe('buildCatalog input checks', () => {
    it('rejects a part mesh that is not in the muscle meshes', () => {
      const bad: Muscle = { ...muscles[1]!, parts: [{ nameEn: 'X', nameZh: null, meshes: { L: ['m:Other.l'] } }] };
      expect(() => buildCatalog([bad], groups)).toThrow(/m:Other\.l/);
    });
    it('rejects a mesh listed in two parts', () => {
      const twoParts: Muscle = {
        ...muscles[1]!,
        parts: [
          { nameEn: 'P1', nameZh: null, meshes: { L: ['m:Head one of B.l'] } },
          { nameEn: 'P2', nameZh: null, meshes: { L: ['m:Head one of B.l'] } },
        ],
      };
      expect(() => buildCatalog([twoParts], groups)).toThrow(/m:Head one of B\.l.*two parts/);
    });
    it('rejects duplicate ids', () => {
      const again: Muscle = { ...muscles[2]!, meshes: { L: ['m:Other.l'], R: ['m:Other.r'] } };
      expect(() => buildCatalog([muscles[2]!, again], groups)).toThrow(/duplicate muscle id c/);
    });
    it('rejects a mesh claimed by two muscles', () => {
      const dup: Muscle = { ...muscles[2]!, id: 'c2', meshes: { L: ['m:C.l'] } };
      expect(() => buildCatalog([muscles[2]!, dup], groups)).toThrow(/m:C\.l/);
    });
  });

  describe('infoFor', () => {
    it('uses individual actions and release when present', () => {
      expect(cat.infoFor(cat.byId('a')!)).toEqual({
        actions: '甲的動作',
        release: { stretch: '甲伸展', pressure: '甲按壓', caution: '小心' },
      });
    });
    it('uses individual actions but the group release when only actions are individual', () => {
      expect(cat.infoFor(cat.byId('b')!)).toEqual({ actions: '乙的動作', release: groupRelease });
    });
    it('falls back to the group for both', () => {
      expect(cat.infoFor(cat.byId('c')!)).toEqual({ actions: '群組動作', release: groupRelease });
    });
    it('returns null release when the group release is null', () => {
      expect(cat.infoFor(cat.byId('mid')!)).toEqual({ actions: '小肌肉動作', release: null });
    });
  });
});
