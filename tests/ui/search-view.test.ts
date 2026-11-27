import { describe, expect, it } from 'vitest';
import { moveIndex, searchRows } from '../../src/ui/search-view.ts';
import { uiCatalog } from './fixture.ts';

const catalog = uiCatalog();

describe('searchRows', () => {
  it('finds by Chinese name and shows both names plus the group', () => {
    expect(searchRows('屈指', catalog)).toEqual([
      { id: 'fdp', primary: '屈指深肌', secondary: 'Flexor digitorum profundus', group: '前臂屈肌群' },
    ]);
  });
  it('finds by partial mixed-case English', () => {
    expect(searchRows('PROfund', catalog).map((r) => r.id)).toEqual(['fdp']);
  });
  it('shows the English name alone when there is no Chinese name', () => {
    expect(searchRows('procerus', catalog)).toEqual([
      { id: 'procerus', primary: 'Procerus', secondary: null, group: '臉部表情肌與頭皮' },
    ]);
  });
  it('keeps duplicates apart by group', () => {
    expect(searchRows('蚓狀肌', catalog).map((r) => r.group)).toEqual(['手部內在肌', '足部內在肌與足底腱膜']);
  });
  it('returns nothing for an empty or unmatched query', () => {
    expect(searchRows('  ', catalog)).toEqual([]);
    expect(searchRows('zzz', catalog)).toEqual([]);
  });
});

describe('moveIndex', () => {
  it('enters the list from nothing', () => {
    expect(moveIndex(-1, 1, 3)).toBe(0);
    expect(moveIndex(-1, -1, 3)).toBe(2);
  });
  it('moves and wraps', () => {
    expect(moveIndex(0, 1, 3)).toBe(1);
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, -1, 3)).toBe(2);
  });
  it('stays at -1 for an empty list', () => {
    expect(moveIndex(-1, 1, 0)).toBe(-1);
    expect(moveIndex(3, -1, 0)).toBe(-1);
  });
});

import { isTypingTarget } from '../../src/ui/search-view.ts';

describe('isTypingTarget', () => {
  it('text fields and editable content are typing', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'search' })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });
  it('the layer slider and buttons are not, so `/` still jumps to search', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'range' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

import { selectAllOnPress } from '../../src/ui/search-view.ts';

describe('selectAllOnPress', () => {
  const press = { composing: false, value: '背闊肌', button: 0, clicks: 1 };
  it('selects the picked name on a click, so typing 股直肌 replaces it', () => {
    expect(selectAllOnPress(press)).toBe(true);
  });
  it('never interrupts an IME composition', () => {
    expect(selectAllOnPress({ ...press, composing: true, value: 'ㄍㄨˇ' })).toBe(false);
  });
  it('leaves a double click (word select) and other buttons to the browser', () => {
    expect(selectAllOnPress({ ...press, clicks: 2 })).toBe(false);
    expect(selectAllOnPress({ ...press, button: 2 })).toBe(false);
  });
  it('does nothing in an empty box', () => {
    expect(selectAllOnPress({ ...press, value: '' })).toBe(false);
  });
});
