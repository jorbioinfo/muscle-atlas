import { describe, expect, it } from 'vitest';
import { cardView, sideLabel } from '../../src/ui/card-view.ts';
import { uiCatalog } from './fixture.ts';

const catalog = uiCatalog();
const m = (id: string) => catalog.byId(id)!;

describe('sideLabel', () => {
  it('names a single side, nothing for the midline', () => {
    expect(sideLabel(['L'])).toBe('左');
    expect(sideLabel(['R'])).toBe('右');
    expect(sideLabel(['M'])).toBeNull();
    expect(sideLabel([])).toBeNull();
  });
  it('names both sides when both are selected', () => {
    expect(sideLabel(['R', 'L'])).toBe('左右兩側');
  });
});

describe('cardView', () => {
  it('uses the Chinese name as title and English as subtitle, with the group name', () => {
    const v = cardView(m('fdp'), ['L'], catalog);
    expect(v.title).toBe('屈指深肌');
    expect(v.subtitle).toBe('Flexor digitorum profundus');
    expect(v.side).toBe('左');
    expect(v.group).toBe('前臂屈肌群');
  });

  it('falls back to the group actions and release', () => {
    const v = cardView(m('fdp'), ['L', 'R'], catalog);
    expect(v.actions).toBe('彎曲手腕。');
    expect(v.release).toEqual([
      { label: '伸展', text: '群組伸展' },
      { label: '按壓', text: '群組按壓' },
      { label: '注意', text: '群組注意' },
    ]);
  });

  it('prefers individual content and omits a missing caution', () => {
    const v = cardView(m('trapezius'), ['R'], catalog);
    expect(v.actions).toBe('個別動作');
    expect(v.release).toEqual([
      { label: '伸展', text: '個別伸展' },
      { label: '按壓', text: '個別按壓' },
    ]);
  });

  it('lists part names verbatim, English when a part has no Chinese name', () => {
    expect(cardView(m('trapezius'), ['L'], catalog).parts).toEqual([
      '斜方肌降部（上斜方肌）',
      'Ascending part of trapezius muscle',
    ]);
    expect(cardView(m('fdp'), ['L'], catalog).parts).toEqual([]);
  });

  it('shows only the English name when nameZh is null, and no release block when release is null', () => {
    const v = cardView(m('procerus'), ['M'], catalog);
    expect(v.title).toBe('Procerus');
    expect(v.subtitle).toBeNull();
    expect(v.side).toBeNull();
    expect(v.release).toBeNull();
    expect(v.group).toBe('臉部表情肌與頭皮');
  });

  it('disambiguates shared Chinese names by group', () => {
    expect(cardView(m('lumbrical-hand'), ['L'], catalog).group).toBe('手部內在肌');
    expect(cardView(m('lumbrical-foot'), ['L'], catalog).group).toBe('足部內在肌與足底腱膜');
  });

  it('shows connective entries the same way', () => {
    const v = cardView(m('it-tract'), ['L'], catalog);
    expect(v.title).toBe('髂脛束');
    expect(v.subtitle).toBe('Iliotibial tract');
  });
});
