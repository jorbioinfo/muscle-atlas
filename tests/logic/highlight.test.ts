import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/data/catalog.ts';
import { loadCatalog } from '../../src/data/load.ts';
import type { Group, Muscle } from '../../src/data/types.ts';
import { parseHighlightFile, resolveHighlight, type HighlightFile } from '../../src/logic/highlight.ts';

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
  it('rejects NaN / Infinity values', () => {
    const f = { version: 1, targets: { a: NaN } } as HighlightFile;
    expect(() => parseHighlightFile(JSON.stringify(f))).toThrow('「a」'); // NaN serialises to null
    expect(() => parseHighlightFile('{"version":1,"targets":{"inf":1e999}}')).toThrow('「inf」');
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
