import { describe, expect, it } from 'vitest';
import { catalogPromptList, checkAnalysis } from '../../bot/analysis.ts';
import type { CheckedAnalysis, RawAnalysis } from '../../bot/types.ts';
import { loadCatalog } from '../../src/data/load.ts';
import { buildHighlightUrl } from '../../src/logic/link.ts';
import { composeReply } from '../../bot/reply.ts';

const catalog = loadCatalog();

function raw(over: Partial<RawAnalysis> = {}): RawAnalysis {
  return {
    notClimbing: false,
    title: '仰角路線',
    summary: '手指與前臂出力為主。',
    targets: [],
    priorities: [],
    confidence: 'medium',
    confidenceReason: '畫面有時被擋住。',
    ...over,
  };
}

function ok(r: ReturnType<typeof checkAnalysis>): CheckedAnalysis {
  if ('failed' in r) throw new Error(`unexpected failure ${r.failed}`);
  return r;
}

const idLike = /[a-z]+-[a-z]+|group:|:[LRM]\b/;

describe('checkAnalysis', () => {
  it('drops unknown keys and bad sides, keeps groups and sided keys', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: [
            { key: 'no-such-muscle', value: 0.5 },
            { key: 'biceps-brachii:left', value: 0.5 },
            { key: 'group:forearm-flexors', value: 0.8 },
            { key: 'flexor-digitorum-profundus:L', value: 0.9 },
          ],
        }),
        catalog,
      ),
    );
    expect(a.file).toEqual({
      version: 1,
      title: '仰角路線',
      targets: { 'group:forearm-flexors': 0.8, 'flexor-digitorum-profundus:L': 0.9 },
    });
    expect(a.dropped.sort()).toEqual(['biceps-brachii:left', 'no-such-muscle']);
  });

  it('drops a side the muscle does not have', () => {
    const a = ok(
      checkAnalysis(raw({ targets: [{ key: 'diaphragm:L', value: 0.5 }, { key: 'diaphragm', value: 0.4 }] }), catalog),
    );
    expect(a.file.targets).toEqual({ diaphragm: 0.4 });
    expect(a.dropped).toEqual(['diaphragm:L']);
  });

  it('clamps above 1, drops NaN, Infinity and zero', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: [
            { key: 'biceps-brachii', value: 1.7 },
            { key: 'brachialis', value: Number.NaN },
            { key: 'brachioradialis', value: Number.POSITIVE_INFINITY },
            { key: 'gastrocnemius', value: 0 },
            { key: 'trapezius', value: -0.3 },
          ],
        }),
        catalog,
      ),
    );
    expect(a.file.targets).toEqual({ 'biceps-brachii': 1 });
    expect(a.dropped).toContain('brachialis');
    expect(a.dropped).toContain('brachioradialis');
  });

  it('last duplicate key wins', () => {
    const a = ok(
      checkAnalysis(raw({ targets: [{ key: 'biceps-brachii', value: 0.2 }, { key: 'biceps-brachii', value: 0.6 }] }), catalog),
    );
    expect(a.file.targets).toEqual({ 'biceps-brachii': 0.6 });
  });

  it('a __proto__ key is dropped and pollutes nothing', () => {
    const a = ok(
      checkAnalysis(raw({ targets: [{ key: '__proto__', value: 0.5 }, { key: 'biceps-brachii', value: 0.5 }] }), catalog),
    );
    expect(Object.keys(a.file.targets)).toEqual(['biceps-brachii']);
    expect(Object.getPrototypeOf(a.file.targets)).toBe(Object.prototype);
    expect(a.dropped).toContain('__proto__');
  });

  it('all-unknown → nothing-valid', () => {
    expect(checkAnalysis(raw({ targets: [{ key: 'nope', value: 1 }, { key: 'group:nope', value: 1 }] }), catalog)).toEqual({
      failed: 'nothing-valid',
    });
    expect(checkAnalysis(raw({ targets: [] }), catalog)).toEqual({ failed: 'nothing-valid' });
  });

  it('notClimbing → not-climbing', () => {
    expect(
      checkAnalysis(raw({ notClimbing: true, targets: [{ key: 'biceps-brachii', value: 1 }] }), catalog),
    ).toEqual({ failed: 'not-climbing' });
  });

  it('a priority whose key was dropped disappears', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: [{ key: 'biceps-brachii', value: 0.7 }, { key: 'fake-muscle', value: 0.9 }],
          priorities: [
            { key: 'fake-muscle', reason: '假的' },
            { key: 'biceps-brachii', reason: '拉的時候出力' },
            { key: 'latissimus-dorsi', reason: '不在 targets 裡' },
          ],
        }),
        catalog,
      ),
    );
    expect(a.priorities).toEqual([{ name: '肱二頭肌（左右兩側）', reason: '拉的時候出力' }]);
  });

  it('six valid priorities → five', () => {
    const keys = ['biceps-brachii', 'brachialis', 'brachioradialis', 'gastrocnemius', 'trapezius', 'latissimus-dorsi'];
    const a = ok(
      checkAnalysis(
        raw({
          targets: keys.map((key) => ({ key, value: 0.5 })),
          priorities: keys.map((key, i) => ({ key, reason: `理由${i}` })),
        }),
        catalog,
      ),
    );
    expect(a.priorities).toHaveLength(5);
    expect(a.priorities.map((p) => p.reason)).toEqual(['理由0', '理由1', '理由2', '理由3', '理由4']);
  });

  it('names are Chinese, sided where needed, and contain no id', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: [
            { key: 'group:forearm-flexors', value: 0.8 },
            { key: 'flexor-digitorum-profundus:L', value: 0.9 },
            { key: 'biceps-brachii:R', value: 0.4 },
            { key: 'latissimus-dorsi', value: 0.6 },
            { key: 'diaphragm', value: 0.3 },
          ],
          priorities: [
            { key: 'group:forearm-flexors', reason: 'a' },
            { key: 'flexor-digitorum-profundus:L', reason: 'b' },
            { key: 'biceps-brachii:R', reason: 'c' },
            { key: 'latissimus-dorsi', reason: 'd' },
            { key: 'diaphragm', reason: 'e' },
          ],
        }),
        catalog,
      ),
    );
    expect(a.priorities.map((p) => p.name)).toEqual([
      '前臂屈肌群',
      '屈指深肌（左）',
      '肱二頭肌（右）',
      '背闊肌（左右兩側）',
      '橫膈',
    ]);
    for (const p of a.priorities) expect(p.name).not.toMatch(idLike);
  });

  it('duplicate priorities are listed once', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: [{ key: 'biceps-brachii', value: 0.7 }],
          priorities: [{ key: 'biceps-brachii', reason: '一' }, { key: 'biceps-brachii', reason: '二' }],
        }),
        catalog,
      ),
    );
    expect(a.priorities).toEqual([{ name: '肱二頭肌（左右兩側）', reason: '一' }]);
  });

  it('cleans control characters from model text and falls back for a blank title', () => {
    const a = ok(
      checkAnalysis(
        raw({
          title: '  \u0000\u001b ',
          summary: '第一行\n第二行\u0007',
          targets: [{ key: 'biceps-brachii', value: 0.7 }],
          priorities: [{ key: 'biceps-brachii', reason: '出力' + String.fromCodePoint(0x202e) + '反轉' }],
          confidenceReason: '原因\r\n',
        }),
        catalog,
      ),
    );
    expect(a.title).toBe('攀岩動作分析');
    expect(a.file.title).toBe('攀岩動作分析');
    expect(a.summary).toBe('第一行\n第二行');
    expect(a.priorities[0]?.reason).toBe('出力反轉');
    expect(a.confidenceReason).toBe('原因');
  });

  it('an unexpected confidence becomes low', () => {
    const r = raw({ targets: [{ key: 'biceps-brachii', value: 0.7 }] });
    (r as unknown as { confidence: string }).confidence = 'certain';
    expect(ok(checkAnalysis(r, catalog)).confidence).toBe('low');
  });

  it('dropped entries are single-line and bounded', () => {
    const a = ok(
      checkAnalysis(raw({ targets: [{ key: 'x\n'.repeat(200), value: 0.5 }, { key: 'biceps-brachii', value: 0.5 }] }), catalog),
    );
    expect(a.dropped).toHaveLength(1);
    expect(a.dropped[0]).not.toContain('\n');
    expect(a.dropped[0]!.length).toBeLessThanOrEqual(80);
  });
});

describe('catalogPromptList', () => {
  const text = catalogPromptList(catalog);
  const lines = text.split('\n');

  it('lists every group followed by its muscles', () => {
    for (const g of catalog.groups) expect(lines).toContain(`group:${g.id} ${g.nameZh}`);
    const gi = lines.indexOf('group:forearm-flexors 前臂屈肌群');
    const next = lines.slice(gi + 1, gi + 9);
    expect(next).toContain('flexor-digitorum-profundus 屈指深肌');
  });

  it('lists every muscle exactly once', () => {
    for (const m of catalog.muscles) {
      expect(lines.filter((l) => l.startsWith(`${m.id} `))).toHaveLength(1);
    }
  });

  it('marks midline entries and states the key rules', () => {
    expect(lines.find((l) => l.startsWith('diaphragm '))).toContain('正中');
    expect(text).toContain(':L');
    expect(text).toContain(':R');
    expect(text).toContain('group:');
  });
});

describe('checkAnalysis bounds untrusted text (fix round 1)', () => {
  const one = [{ key: 'biceps-brachii', value: 0.7 }];
  const cps = (s: string) => Array.from(s).length;

  it('a 100k-space summary is handled in well under 200 ms', () => {
    const summary = 'a' + ' '.repeat(100_000) + 'b'; // a long run with no newline after it
    const t0 = performance.now();
    const a = ok(checkAnalysis(raw({ targets: one, summary }), catalog));
    expect(performance.now() - t0).toBeLessThan(200);
    expect(cps(a.summary)).toBeLessThanOrEqual(4096);
  });

  it('trailing spaces before a newline are still removed', () => {
    expect(ok(checkAnalysis(raw({ targets: one, summary: '第一行  \t\n第二行' }), catalog)).summary).toBe('第一行\n第二行');
  });

  it('every model string is clipped', () => {
    const a = ok(
      checkAnalysis(
        raw({
          targets: one,
          summary: '長'.repeat(10_000),
          confidenceReason: '因'.repeat(5000),
          priorities: [{ key: 'biceps-brachii', reason: '理'.repeat(5000) }],
        }),
        catalog,
      ),
    );
    expect(cps(a.summary)).toBeLessThanOrEqual(4096);
    expect(cps(a.confidenceReason)).toBeLessThanOrEqual(200);
    expect(cps(a.priorities[0]!.reason)).toBeLessThanOrEqual(200);
  });

  it('trims what the schema no longer bounds tightly: title to 60, summary to 1200, priorities to 5 (M1)', () => {
    const keys = ['biceps-brachii', 'brachialis', 'brachioradialis', 'latissimus-dorsi', 'teres-major', 'infraspinatus'];
    const a = ok(
      checkAnalysis(
        raw({
          title: '題'.repeat(399) + '🧗',
          summary: '長'.repeat(3999),
          targets: keys.map((key) => ({ key, value: 0.5 })),
          priorities: Array.from({ length: 20 }, (_, i) => ({ key: keys[i % keys.length]!, reason: '理'.repeat(999) })),
        }),
        catalog,
      ),
    );
    expect(cps(a.title)).toBe(60);
    expect(a.file.title).toBe(a.title);
    expect(cps(a.summary)).toBe(1200);
    expect(a.priorities).toHaveLength(5);
    for (const p of a.priorities) expect(cps(p.reason)).toBeLessThanOrEqual(200);
  });

  it('a 5000-char confidenceReason still leaves the summary in the reply', () => {
    const a = ok(
      checkAnalysis(
        raw({ targets: one, summary: '手指與前臂出力為主。', confidenceReason: '因'.repeat(5000) }),
        catalog,
      ),
    );
    const out = composeReply(a, 'https://jorbioinfo.github.io/muscle-atlas/#h=1.abc', { sparse: false });
    expect(out).toContain('手指與前臂出力為主。');
  });

  it('dropped keeps the first 20 entries plus a +N marker', () => {
    const targets = [...Array.from({ length: 30 }, (_, i) => ({ key: `fake-${i}`, value: 0.5 })), ...one];
    const a = ok(checkAnalysis(raw({ targets }), catalog));
    expect(a.dropped).toHaveLength(21);
    expect(a.dropped.slice(0, 20)).toEqual(Array.from({ length: 20 }, (_, i) => `fake-${i}`));
    expect(a.dropped[20]).toBe('+10');
  });

  it('dropped entries carry no bidi controls', () => {
    const rlo = String.fromCodePoint(0x202e);
    const a = ok(checkAnalysis(raw({ targets: [{ key: `x${rlo}y`, value: 0.5 }, ...one] }), catalog));
    expect(a.dropped).toHaveLength(1);
    expect(a.dropped[0]).not.toContain(rlo);
  });

  it('values are rounded to 2 decimals; one that rounds to 0 is removed', () => {
    const a = ok(
      checkAnalysis(
        raw({ targets: [{ key: 'biceps-brachii', value: 0.123456 }, { key: 'brachialis', value: 0.004 }] }),
        catalog,
      ),
    );
    expect(a.file.targets).toEqual({ 'biceps-brachii': 0.12 });
    expect(a.dropped).toEqual([]);
  });

  it('450 valid keys → at most the 80 highest, and the reply fits', async () => {
    const keys: string[] = [];
    for (const m of catalog.muscles) {
      if (m.meshes.L && m.meshes.R) keys.push(m.id, `${m.id}:L`, `${m.id}:R`);
    }
    const targets = keys.slice(0, 450).map((key, i) => ({ key, value: ((i % 97) + 1) / 100 }));
    expect(targets).toHaveLength(450);
    const a = ok(checkAnalysis(raw({ targets }), catalog));
    const vals = Object.values(a.file.targets);
    expect(vals.length).toBe(80);
    const cutoff = [...targets.map((t) => t.value)].sort((x, y) => y - x)[79]!;
    for (const v of vals) expect(v).toBeGreaterThanOrEqual(cutoff);
    expect(a.dropped).toHaveLength(21);
    expect(a.dropped[20]).toBe(`+${450 - 80 - 20}`);
    const link = await buildHighlightUrl('https://jorbioinfo.github.io/muscle-atlas/', a.file);
    const out = composeReply(a, link, { sparse: true });
    expect(out.length).toBeLessThanOrEqual(4096);
    expect(out.endsWith('\n' + link)).toBe(true);
  });
});
