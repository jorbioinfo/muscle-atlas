import { describe, expect, it } from 'vitest';
import { MESSAGES, composeReply } from '../../bot/reply.ts';
import type { CheckedAnalysis } from '../../bot/types.ts';

const link = 'https://jorbioinfo.github.io/muscle-atlas/#h=1.abcDEF_-123';

function analysis(over: Partial<CheckedAnalysis> = {}): CheckedAnalysis {
  return {
    file: { version: 1, title: '仰角路線', targets: { 'biceps-brachii': 0.7 } },
    title: '仰角路線',
    summary: '手指與前臂出力為主。',
    priorities: [
      { name: '屈指深肌（左）', reason: '抓小點時最吃力' },
      { name: '背闊肌（左右兩側）', reason: '把身體拉近岩壁' },
    ],
    confidence: 'medium',
    confidenceReason: '畫面有時被擋住。',
    dropped: [],
    ...over,
  };
}

describe('composeReply', () => {
  it('states the estimate disclaimer, numbered priorities and the link last', () => {
    const out = composeReply(analysis(), link, { sparse: false });
    expect(out).toContain('依畫面推估，不是量測');
    expect(out).toContain('1. 屈指深肌（左）');
    expect(out).toContain('2. 背闊肌（左右兩側）');
    expect(out).toContain('把身體拉近岩壁');
    expect(out).toContain('仰角路線');
    expect(out).toContain('手指與前臂出力為主。');
    expect(out).toContain('中');
    const lines = out.split('\n');
    expect(lines[lines.length - 1]).toBe(link);
    expect(out).not.toContain('取樣');
  });

  it('a 6000-char summary is trimmed to fit 4096 and still ends with the link', () => {
    const out = composeReply(analysis({ summary: '長'.repeat(6000) }), link, { sparse: false });
    expect(out.length).toBeLessThanOrEqual(4096);
    expect(out.endsWith('\n' + link)).toBe(true);
    expect(out).toContain('依畫面推估，不是量測');
    expect(out).toContain('1. 屈指深肌（左）');
  });

  it('long reasons are trimmed after the summary', () => {
    const out = composeReply(
      analysis({
        summary: '短摘要',
        priorities: Array.from({ length: 5 }, (_, i) => ({ name: `肌肉${i}`, reason: '理'.repeat(2000) })),
      }),
      link,
      { sparse: true },
    );
    expect(out.length).toBeLessThanOrEqual(4096);
    expect(out.endsWith('\n' + link)).toBe(true);
    for (let i = 0; i < 5; i++) expect(out).toContain(`${i + 1}. 肌肉${i}`);
    expect(out).toContain('依畫面推估，不是量測');
  });

  it('never splits a surrogate pair when trimming', () => {
    const out = composeReply(analysis({ summary: '🧗'.repeat(3000) }), link, { sparse: false });
    expect(out.length).toBeLessThanOrEqual(4096);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('sparse: true adds the sparse-sampling note', () => {
    const out = composeReply(analysis(), link, { sparse: true });
    expect(out).toContain(MESSAGES.sparseNote);
  });

  it('refuses a link that is not one line', () => {
    expect(() => composeReply(analysis(), 'https://x.test/\nspoof', { sparse: false })).toThrow();
  });
});

describe('MESSAGES', () => {
  it('has every fixed text, in Chinese', () => {
    for (const k of ['received', 'help', 'tooBig', 'notVideo', 'notClimbing', 'failed', 'dailyLimit'] as const) {
      expect(MESSAGES[k]).toMatch(/[一-鿿]/);
    }
  });
});

describe('composeReply last-resort paths (fix round 1)', () => {
  it('a very long link sheds the confidence reason and long title but keeps the disclaimer and link', () => {
    const a = analysis({ title: '題'.repeat(60), confidenceReason: '因'.repeat(200) });
    const link = 'https://jorbioinfo.github.io/muscle-atlas/#h=1.' + 'a'.repeat(3850);
    const out = composeReply(a, link, { sparse: true });
    expect(out.length).toBeLessThanOrEqual(4096);
    expect(out.endsWith('\n' + link)).toBe(true);
    expect(out).toContain('依畫面推估，不是量測');
    expect(out).not.toContain('因因因');
    expect(out).not.toContain('題'.repeat(21));
  });

  it('throws when the link alone leaves no room', () => {
    const link = 'https://jorbioinfo.github.io/muscle-atlas/#h=1.' + 'a'.repeat(4096);
    expect(() => composeReply(analysis(), link, { sparse: false })).toThrow(/長度上限/);
  });
});
