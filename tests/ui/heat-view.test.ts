import { describe, expect, it } from 'vitest';
import type { ResolvedHighlight } from '../../src/logic/highlight.ts';
import {
  heatRows,
  isValidHighlightName,
  readHighlightResponse,
  unknownNote,
  validateHighlight,
} from '../../src/ui/heat-view.ts';
import { uiCatalog } from './fixture.ts';

const catalog = uiCatalog();
const resolved = (entries: [string, number][], unknown: string[] = []): ResolvedHighlight => ({
  intensities: new Map(entries),
  unknown,
});

describe('isValidHighlightName', () => {
  it('accepts letters, digits, hyphen and underscore', () => {
    for (const n of ['sample', 'Climb_2026-11-28', 'a', '0']) expect(isValidHighlightName(n)).toBe(true);
  });
  it('rejects everything else', () => {
    for (const n of ['', '../x', 'a/b', 'a.json', '不存在', 'a b', '%2e%2e', 'a\\b', 'x?y']) {
      expect(isValidHighlightName(n)).toBe(false);
    }
  });
});

describe('heatRows', () => {
  it('orders by intensity, high to low, catalog order on ties', () => {
    const rows = heatRows(resolved([['fdp:L', 0.4], ['fdp:R', 0.4], ['trapezius:L', 0.9], ['trapezius:R', 0.9], ['procerus:L', 0.4], ['procerus:R', 0.4]]), catalog);
    expect(rows.map((r) => r.muscleId)).toEqual(['trapezius', 'procerus', 'fdp']);
  });

  it('merges both sides into one row when their intensity is equal', () => {
    const [row] = heatRows(resolved([['fdp:L', 0.6], ['fdp:R', 0.6]]), catalog);
    expect(row).toEqual({
      muscleId: 'fdp',
      keys: ['fdp:L', 'fdp:R'],
      side: null,
      intensity: 0.6,
      title: '屈指深肌',
      group: '前臂屈肌群',
    });
  });

  it('splits sides with different intensities into 左 / 右 rows', () => {
    const rows = heatRows(resolved([['fdp:L', 0.3], ['fdp:R', 0.8]]), catalog);
    expect(rows.map((r) => [r.side, r.keys, r.intensity])).toEqual([
      ['右', ['fdp:R'], 0.8],
      ['左', ['fdp:L'], 0.3],
    ]);
  });

  it('labels a single highlighted side', () => {
    const rows = heatRows(resolved([['trapezius:L', 0.4]]), catalog);
    expect(rows.map((r) => [r.side, r.keys])).toEqual([['左', ['trapezius:L']]]);
  });

  it('uses the English name when there is no Chinese name', () => {
    expect(heatRows(resolved([['procerus:L', 1], ['procerus:R', 1]]), catalog)[0]!.title).toBe('Procerus');
  });

  it('is empty for an empty highlight', () => {
    expect(heatRows(resolved([]), catalog)).toEqual([]);
  });
});

describe('unknownNote', () => {
  it('counts unrecognised keys', () => {
    expect(unknownNote(resolved([], ['x', 'y']))).toBe('有 2 個代號無法辨識');
    expect(unknownNote(resolved([]))).toBeNull();
  });
});

describe('validateHighlight', () => {
  it('passes a valid object through the parser rules', () => {
    expect(validateHighlight({ version: 1, title: 't', targets: { fdp: 0.5 } })).toEqual({
      version: 1,
      title: 't',
      targets: { fdp: 0.5 },
    });
  });
  it('rejects what the parser rejects, with its message', () => {
    expect(() => validateHighlight({ version: 2, targets: {} })).toThrow(/version/);
    expect(() => validateHighlight({ version: 1 })).toThrow('亮起檔案缺少 targets 物件');
    expect(() => validateHighlight({ version: 1, targets: { fdp: 'high' } })).toThrow(/有限數字/);
    expect(() => validateHighlight({ version: 1, targets: { fdp: Number.NaN } })).toThrow(/有限數字/);
    expect(() => validateHighlight(undefined)).toThrow();
    expect(() => validateHighlight([1])).toThrow(/最外層必須是物件/);
  });
  it('rejects objects that cannot be serialised', () => {
    const cyclic: Record<string, unknown> = { version: 1 };
    cyclic.self = cyclic;
    expect(() => validateHighlight(cyclic)).toThrow('亮起資料無法讀取');
  });
});

describe('readHighlightResponse', () => {
  const ok = (text: string, contentType = 'application/json') => ({ ok: true, status: 200, contentType, text });

  it('parses a JSON file', () => {
    expect(readHighlightResponse(ok('{"version":1,"targets":{"fdp":1}}'), 'sample').targets).toEqual({ fdp: 1 });
  });
  it('reports a missing file for 404', () => {
    expect(() => readHighlightResponse({ ok: false, status: 404, contentType: '', text: '' }, 'nope')).toThrow(
      '找不到亮起檔案：nope.json',
    );
  });
  it('reports the dev server index.html fallback as a missing file, not a JSON error', () => {
    expect(() => readHighlightResponse(ok('<!doctype html><html></html>', 'text/html'), 'nope')).toThrow(
      '找不到亮起檔案：nope.json',
    );
    expect(() => readHighlightResponse(ok('  <!doctype html>', ''), 'nope')).toThrow('找不到亮起檔案：nope.json');
  });
  it('passes the parser message through for a bad file', () => {
    expect(() => readHighlightResponse(ok('{"version":1'), 'bad')).toThrow('亮起檔案不是有效的 JSON');
  });
});

import { dropUninvolved } from '../../src/ui/heat-view.ts';

describe('dropUninvolved', () => {
  it('treats an intensity of exactly 0 as not involved: not lit, not listed', () => {
    const r = dropUninvolved(resolved([['fdp:L', 0], ['fdp:R', 0.5]], ['x']));
    expect([...r.intensities]).toEqual([['fdp:R', 0.5]]);
    expect(r.unknown).toEqual(['x']);
    expect(heatRows(r, catalog).map((row) => row.keys)).toEqual([['fdp:R']]);
  });
  it('leaves nothing when every target is 0', () => {
    expect(dropUninvolved(resolved([['fdp:L', 0]])).intensities.size).toBe(0);
  });
});
