import { buildCatalog } from '../../src/data/catalog.ts';
import type { Group, Muscle } from '../../src/data/types.ts';

const groups: Group[] = [
  {
    id: 'flex',
    nameZh: '前臂屈肌群',
    actions: '彎曲手腕。',
    release: { stretch: '群組伸展', pressure: '群組按壓', caution: '群組注意' },
  },
  { id: 'face', nameZh: '臉部表情肌與頭皮', actions: '做出表情。', release: null },
  { id: 'hand', nameZh: '手部內在肌', actions: '手指動作。', release: null },
  { id: 'foot', nameZh: '足部內在肌與足底腱膜', actions: '足部動作。', release: null },
];

const base = { kind: 'muscle', region: 'upper-limb', layer: 1 } as const;

export const muscles: Muscle[] = [
  {
    ...base,
    id: 'trapezius',
    nameEn: 'Trapezius muscle',
    nameZh: '斜方肌',
    group: 'flex',
    meshes: { L: ['m:Desc.l', 'm:Asc.l'], R: ['m:Desc.r', 'm:Asc.r'] },
    parts: [
      { nameEn: 'Descending part of trapezius muscle', nameZh: '斜方肌降部（上斜方肌）', meshes: { L: ['m:Desc.l'], R: ['m:Desc.r'] } },
      { nameEn: 'Ascending part of trapezius muscle', nameZh: null, meshes: { L: ['m:Asc.l'], R: ['m:Asc.r'] } },
    ],
    actions: '個別動作',
    release: { stretch: '個別伸展', pressure: '個別按壓' },
  },
  { ...base, id: 'procerus', nameEn: 'Procerus', nameZh: null, group: 'face', meshes: { M: ['m:Procerus'] } },
  {
    ...base,
    id: 'fdp',
    nameEn: 'Flexor digitorum profundus',
    nameZh: '屈指深肌',
    group: 'flex',
    layer: 3,
    meshes: { L: ['m:FDP.l'], R: ['m:FDP.r'] },
  },
  {
    ...base,
    id: 'it-tract',
    kind: 'connective',
    nameEn: 'Iliotibial tract',
    nameZh: '髂脛束',
    group: 'flex',
    meshes: { L: ['m:IT.l'], R: ['m:IT.r'] },
  },
  { ...base, id: 'lumbrical-hand', nameEn: 'Lumbrical muscles of hand', nameZh: '蚓狀肌', group: 'hand', meshes: { L: ['m:LH.l'], R: ['m:LH.r'] } },
  { ...base, id: 'lumbrical-foot', nameEn: 'Lumbrical muscles of foot', nameZh: '蚓狀肌', group: 'foot', meshes: { L: ['m:LF.l'], R: ['m:LF.r'] } },
];

export const uiCatalog = () => buildCatalog(muscles, groups);
