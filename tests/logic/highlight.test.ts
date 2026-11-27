import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/data/catalog.ts';
import { loadCatalog } from '../../src/data/load.ts';
import type { Group, Muscle } from '../../src/data/types.ts';
import {
  parseHighlightFile,
  parseHighlightText,
  resolveHighlight,
  validateHighlight,
} from '../../src/logic/highlight.ts';

const groups: Group[] = [
  { id: 'g1', nameZh: '群組一', actions: '', release: null },
  { id: 'g2', nameZh: '群組二', actions: '', release: null },
  { id: 'g-mid', nameZh: '正中群組', actions: '', release: null },
];
const base = { kind: 'muscle' as const, region: 'forearm' as const, layer: 1 };
const muscles: Muscle[] = [
  { ...base, id: 'a', nameEn: 'A', nameZh: '甲', group: 'g1', meshes: { L: ['a.l'], R: ['a.r'] } },
  { ...base, id: 'b', nameEn: 'B', nameZh: '乙', group: 'g1', meshes: { L: ['b.l'], R: ['b.r'] } },
  { ...base, id: 'c', nameEn: 'C', nameZh: '丙', group: 'g2', meshes: { L: ['c.l'], R: ['c.r'] } },
  { ...base, id: 'mid', nameEn: 'Mid', nameZh: '正中', group: 'g-mid', region: 'chest-abdomen', meshes: { M: ['mid'] } },
];
const cat = buildCatalog(muscles, groups);
const run = (targets: Record<string, number>) => resolveHighlight({ version: 1, targets }, cat);

describe('resolveHighlight', () => {
  it('unsided key lights both sides', () => {
    const r = run({ a: 0.8 });
    expect(r.intensities.get('a:L')).toBe(0.8);
    expect(r.intensities.get('a:R')).toBe(0.8);
    expect(r.intensities.size).toBe(2);
  });
  it('sided key lights one side only', () => {
    const r = run({ 'a:L': 0.8 });
    expect([...r.intensities.keys()]).toEqual(['a:L']);
  });
  it('group key lights every muscle of the group, both sides', () => {
    const r = run({ 'group:g1': 0.4 });
    expect([...r.intensities.keys()].sort()).toEqual(['a:L', 'a:R', 'b:L', 'b:R']);
    expect(r.intensities.get('b:R')).toBe(0.4);
  });
  it('muscle key beats group key', () => {
    const r = run({ 'group:g1': 0.9, a: 0.3 });
    expect(r.intensities.get('a:L')).toBe(0.3);
    expect(r.intensities.get('b:L')).toBe(0.9);
  });
  it('sided key beats group key', () => {
    const r = run({ 'group:g1': 0.9, 'a:R': 0.2 });
    expect(r.intensities.get('a:R')).toBe(0.2);
    expect(r.intensities.get('a:L')).toBe(0.9);
  });
  it('sided key beats unsided key', () => {
    const r = run({ a: 0.5, 'a:L': 0.7 });
    expect(r.intensities.get('a:L')).toBe(0.7);
    expect(r.intensities.get('a:R')).toBe(0.5);
  });
  it('midline muscle expands to M only', () => {
    const r = run({ mid: 0.6 });
    expect([...r.intensities.entries()]).toEqual([['mid:M', 0.6]]);
    expect(run({ 'group:g-mid': 0.2 }).intensities.get('mid:M')).toBe(0.2);
  });
  it('sided key for a side the muscle lacks is unknown', () => {
    const r = run({ 'mid:L': 0.5, 'a:M': 0.5 });
    expect(r.unknown.sort()).toEqual(['a:M', 'mid:L']);
    expect(r.intensities.size).toBe(0);
  });
  it('resolves group, unsided and sided keys hitting one muscle at once', () => {
    const r = run({ 'group:g1': 0.1, a: 0.5, 'a:L': 0.9 });
    expect(r.intensities.get('a:L')).toBe(0.9);
    expect(r.intensities.get('a:R')).toBe(0.5);
    expect(r.intensities.get('b:L')).toBe(0.1);
    expect(r.intensities.get('b:R')).toBe(0.1);
  });
  it('puts __proto__ and constructor keys in unknown', () => {
    const targets = Object.fromEntries([['__proto__', 0.5], ['constructor', 0.5], ['group:constructor', 0.5]]);
    const r = run(targets);
    expect(r.unknown.sort()).toEqual(['__proto__', 'constructor', 'group:constructor']);
    expect(r.intensities.size).toBe(0);
  });
  it('clamps intensity to 0..1', () => {
    const r = run({ a: 1.7, 'b:L': -0.2 });
    expect(r.intensities.get('a:L')).toBe(1);
    expect(r.intensities.get('b:L')).toBe(0);
  });
  it('reports unknown keys and keeps the rest', () => {
    const r = run({ nope: 0.5, 'group:nope': 0.5, a: 0.5 });
    expect(r.unknown.sort()).toEqual(['group:nope', 'nope']);
    expect(r.intensities.get('a:L')).toBe(0.5);
  });
});

describe('parseHighlightFile', () => {
  const ok = JSON.stringify({ version: 1, title: 't', targets: { a: 0.5 } });
  it('parses a valid file', () => {
    expect(parseHighlightFile(ok)).toEqual({ version: 1, title: 't', targets: { a: 0.5 } });
  });
  it('rejects non-JSON', () => {
    expect(() => parseHighlightFile('not json')).toThrow('不是有效的 JSON');
  });
  it('rejects missing targets', () => {
    expect(() => parseHighlightFile('{"version":1}')).toThrow('targets');
  });
  it('rejects unsupported version', () => {
    expect(() => parseHighlightFile('{"version":2,"targets":{}}')).toThrow('version');
  });
  it('rejects non-numeric values and names the key', () => {
    expect(() => parseHighlightFile('{"version":1,"targets":{"a":"high"}}')).toThrow('「a」');
    expect(() => parseHighlightFile('{"version":1,"targets":{"zz":null}}')).toThrow('「zz」');
  });
  it('rejects an out-of-range literal in a file, naming it', () => {
    // 1e999 parses to Infinity
    expect(() => parseHighlightFile('{"version":1,"targets":{"inf":1e999}}')).toThrow('targets 的「inf」必須是有限數字，收到 Infinity');
  });
  it('parseHighlightText only checks JSON syntax', () => {
    expect(parseHighlightText('{"version":2}')).toEqual({ version: 2 });
    expect(() => parseHighlightText('{')).toThrow('亮起檔案不是有效的 JSON');
  });
});

describe('validateHighlight (objects from highlight(), and parsed files)', () => {
  it('names NaN, Infinity and undefined instead of the null they serialise to', () => {
    expect(() => validateHighlight({ version: 1, targets: { a: NaN } })).toThrow('targets 的「a」必須是有限數字，收到 NaN');
    expect(() => validateHighlight({ version: 1, targets: { a: Infinity } })).toThrow('收到 Infinity');
    expect(() => validateHighlight({ version: 1, targets: { a: -Infinity } })).toThrow('收到 -Infinity');
    expect(() => validateHighlight({ version: 1, targets: { a: undefined } })).toThrow('targets 的「a」必須是有限數字，收到 undefined（沒有值）');
    expect(() => validateHighlight({ version: 1, targets: { a: null } })).toThrow('收到 null');
    expect(() => validateHighlight({ version: 1, targets: { a: 'high' } })).toThrow('收到 "high"');
    expect(() => validateHighlight({ version: 1, targets: { a: [0.5] } })).toThrow('收到 陣列');
  });
  it('rejects a value that is not an object', () => {
    for (const v of [undefined, null, 'x', 1, [1]]) expect(() => validateHighlight(v)).toThrow('亮起檔案格式錯誤：最外層必須是物件');
  });
  it('names the version it got', () => {
    expect(() => validateHighlight({ targets: {} })).toThrow('收到 undefined（沒有值）');
    expect(() => validateHighlight({ version: '1', targets: {} })).toThrow('收到 "1"');
  });
  it('does not need the object to be serialisable', () => {
    const cyclic: Record<string, unknown> = { version: 1, targets: { a: 0.5 } };
    cyclic.self = cyclic;
    expect(validateHighlight(cyclic)).toEqual({ version: 1, targets: { a: 0.5 } });
  });
  it('keeps a "__proto__" key as a plain target (reported unknown later, never a prototype)', () => {
    const f = validateHighlight(parseHighlightText('{"version":1,"targets":{"__proto__":0.5}}'));
    expect(Object.keys(f.targets)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(f.targets)).toBe(Object.prototype);
    expect(resolveHighlight(f, cat).unknown).toEqual(['__proto__']);
  });
  it('keeps only the file fields', () => {
    expect(validateHighlight({ version: 1, title: 't', targets: { a: 1 }, extra: 1 })).toEqual({ version: 1, title: 't', targets: { a: 1 } });
    expect(validateHighlight({ version: 1, title: 5, targets: {} })).toEqual({ version: 1, targets: {} });
  });
});

describe('sample.json', () => {
  it('resolves against the real catalog with no unknown keys', () => {
    const text = readFileSync('public/highlights/sample.json', 'utf8');
    const r = resolveHighlight(parseHighlightFile(text), loadCatalog());
    expect(r.unknown).toEqual([]);
    expect(r.intensities.size).toBeGreaterThan(0);
  });
});
