import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../../src/data/load.ts';
import { renderIdsMarkdown } from '../../tools/ids-doc.ts';

const catalog = loadCatalog();

describe('ids (the contract highlight files are written against)', () => {
  it('are pinned: a renamed or removed id breaks every old highlight file that uses it', () => {
    // If this fails because an English name was corrected, the id changed with it: old highlight
    // files now light nothing for it. Only update the snapshot (vitest -u) on purpose, and say so.
    expect({
      muscles: catalog.muscles.map((m) => m.id).sort(),
      groups: catalog.groups.map((g) => g.id).sort(),
    }).toMatchSnapshot();
  });

  it('docs/ids.md is current (regenerate with npm run docs:ids)', () => {
    expect(readFileSync('docs/ids.md', 'utf8')).toBe(renderIdsMarkdown(catalog.muscles, catalog.groups));
  });
});
