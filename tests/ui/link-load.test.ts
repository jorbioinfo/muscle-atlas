import { describe, expect, it } from 'vitest';
import { dropLinkEntry, pickHighlightSource } from '../../src/ui/link-load.ts';

describe('pickHighlightSource', () => {
  it('is none with neither a ?highlight= param nor an h= entry', () => {
    expect(pickHighlightSource('', '')).toBe('none');
  });
  it('is param for ?highlight= alone', () => {
    expect(pickHighlightSource('?highlight=sample', '')).toBe('param');
  });
  it('is fragment when the hash has an h= entry, even with ?highlight=', () => {
    expect(pickHighlightSource('?highlight=sample', '#h=1.abc')).toBe('fragment');
  });
  it('finds the h= entry among other & entries', () => {
    expect(pickHighlightSource('', '#x=1&h=1.abc')).toBe('fragment');
  });
  it('does not take an entry that only starts with h as h=', () => {
    expect(pickHighlightSource('', '#hh=1')).toBe('none');
  });
});

describe('dropLinkEntry', () => {
  it('removes the h= entry and keeps the others', () => {
    expect(dropLinkEntry('#x=1&h=1.abc&y=2')).toBe('#x=1&y=2');
  });
  it('leaves an empty hash when h= was the only entry', () => {
    expect(dropLinkEntry('#h=1.abc')).toBe('');
  });
  it('leaves a hash without an h= entry as it is', () => {
    expect(dropLinkEntry('#hh=1')).toBe('#hh=1');
    expect(dropLinkEntry('')).toBe('');
  });
});
