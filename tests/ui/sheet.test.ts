import { describe, expect, it } from 'vitest';
import { nextSheetState, sheetLabel } from '../../src/ui/sheet.ts';

describe('nextSheetState', () => {
  it('content (a card or highlight list appears) peeks, unless the sheet is already open', () => {
    expect(nextSheetState('closed', 'content')).toBe('peek');
    expect(nextSheetState('peek', 'content')).toBe('peek');
    expect(nextSheetState('open', 'content')).toBe('open');
  });
  it('toggle flips peek and open; a closed sheet has no bar to tap', () => {
    expect(nextSheetState('peek', 'toggle')).toBe('open');
    expect(nextSheetState('open', 'toggle')).toBe('peek');
    expect(nextSheetState('closed', 'toggle')).toBe('closed');
  });
  it('empty closes from every state', () => {
    expect(nextSheetState('closed', 'empty')).toBe('closed');
    expect(nextSheetState('peek', 'empty')).toBe('closed');
    expect(nextSheetState('open', 'empty')).toBe('closed');
  });
});

describe('sheetLabel', () => {
  it('names the selected muscle', () => {
    expect(sheetLabel({ muscle: '肱肌', heat: { title: '抱石後', count: 11 } })).toBe('肱肌');
  });
  it('shows the analysis title with the lit count when no muscle is selected', () => {
    expect(sheetLabel({ muscle: null, heat: { title: '抱石後（範例）', count: 11 } })).toBe('抱石後（範例） · 亮起 11 條');
  });
  it('is null when there is nothing to show', () => {
    expect(sheetLabel({ muscle: null, heat: null })).toBeNull();
  });
});
