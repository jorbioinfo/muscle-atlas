import { isSide, makeKey, parseKey, SIDES } from '../data/keys.ts';
import type { Catalog } from '../data/types.ts';
import { clamp01 } from './clamp.ts';

// 檔案格式（日後影片分析的輸出格式）
export interface HighlightFile {
  version: 1;
  title?: string;
  targets: Record<string, number>; // 鍵：'<muscleId>' 兩側；'<muscleId>:L'/':R' 單側；'group:<groupId>' 整個肌群；值為 0–1 強度
  summary?: string;
  priorities?: { key: string; reason: string }[];
  confidence?: { level: '高' | '中' | '低'; reason: string };
  video?: HighlightVideo;
  timeline?: HighlightTimeline;
  provenance?: string;
}

export interface HighlightVideo {
  file: string;
  duration: number;
  width: number;
  height: number;
  credit: string;
  source?: string;
}

export interface HighlightSegment {
  t0: number;
  t1: number;
  at?: number;
  label: string;
  note: string;
  targets: HighlightFile['targets'];
}

export interface HighlightTimeline {
  duration: number;
  segments: HighlightSegment[];
}

export interface ResolvedHighlight {
  intensities: Map<string, number>; // 鍵為 '<muscleId>:<Side>'
  unknown: string[]; // 目錄中找不到的鍵
}

/** Text → value. Only the JSON syntax is checked here; `validateHighlight` checks the content. */
export function parseHighlightText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('亮起檔案不是有效的 JSON');
  }
}

/** How a received value reads in a message: NaN, Infinity and undefined by name, never as null. */
function shown(v: unknown): string {
  if (v === undefined) return 'undefined（沒有值）';
  if (typeof v === 'number') return String(v); // NaN, Infinity, -Infinity, 0.5
  if (Array.isArray(v)) return '陣列';
  if (typeof v === 'object' && v !== null) return '物件';
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

/**
 * Pure: the highlight file a value describes, or a one-line Chinese error naming the problem.
 * The one validation for both paths: a parsed `?highlight=` file and an object handed to
 * `window.muscleAtlas.highlight(...)` (which may hold NaN, Infinity or undefined, and need not be
 * serialisable). Optional fields are read independently of the base heat map.
 */
export function validateHighlight(value: unknown): HighlightFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('亮起檔案格式錯誤：最外層必須是物件');
  }
  const obj = value as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`亮起檔案的 version 不支援（目前只支援 1，收到 ${shown(obj.version)}）`);
  }
  const file: HighlightFile = { version: 1, targets: copyTargets(obj.targets) };
  if (typeof obj.title === 'string') file.title = truncate(obj.title, 120);
  optional(file, obj, 'summary', (v) => bounded(v, 1200));
  optional(file, obj, 'priorities', readPriorities);
  optional(file, obj, 'confidence', readConfidence);
  optional(file, obj, 'timeline', readTimeline);
  optional(file, obj, 'video', readVideo);
  optional(file, obj, 'provenance', (v) => bounded(v, 200));
  return file;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
}

function copyTargets(value: unknown): HighlightFile['targets'] {
  const targets = record(value);
  if (!targets) throw new Error('亮起檔案缺少 targets 物件');
  const copy: Record<string, number> = {};
  for (const [key, v] of Object.entries(targets)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`targets 的「${key}」必須是有限數字，收到 ${shown(v)}`);
    }
    Object.defineProperty(copy, key, { value: v, enumerable: true, writable: true, configurable: true }); // '__proto__' stays a plain key
  }
  return copy;
}

function bounded(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length <= max ? value : undefined;
}

/** The first `max` code points of `value`: a surrogate pair is never split. */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value; // never more code points than UTF-16 units
  let end = 0;
  let count = 0;
  for (const char of value) {
    if (count === max) break;
    end += char.length;
    count++;
  }
  return value.slice(0, end);
}

/**
 * A plain copy of at most `max` items, or undefined when there are more. Read by index from a
 * length taken once, so an array Proxy cannot pass the cap with one length and then yield more.
 */
function snapshot(value: unknown, max: number): unknown[] | undefined {
  if (!Array.isArray(value)) return;
  const count = Math.min(value.length, max + 1);
  const copy: unknown[] = [];
  for (let i = 0; i < count; i++) copy.push(value[i]);
  return copy.length > max ? undefined : copy;
}

function optional<K extends keyof HighlightFile>(
  file: HighlightFile, obj: Record<string, unknown>, key: K, read: (v: unknown) => HighlightFile[K],
) {
  // The public JS API can receive accessors and other values that JSON cannot express.
  try {
    const value = read(obj[key]);
    if (value !== undefined) file[key] = value;
  } catch {
    // A malformed optional field leaves the base file usable.
  }
}

function readPriorities(value: unknown): HighlightFile['priorities'] {
  const items = snapshot(value, 5);
  if (!items) return;
  const result: NonNullable<HighlightFile['priorities']> = [];
  for (const item of items) {
    const entry = record(item);
    const key = bounded(entry?.key, 128);
    const reason = bounded(entry?.reason, 200);
    if (!key || reason === undefined) return;
    result.push({ key, reason });
  }
  return result;
}

function readConfidence(value: unknown): HighlightFile['confidence'] {
  const entry = record(value);
  const level = entry?.level;
  const reason = bounded(entry?.reason, 200);
  if ((level === '高' || level === '中' || level === '低') && reason !== undefined) return { level, reason };
}

function isDuration(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && value <= 3600;
}

function readTimeline(value: unknown): HighlightTimeline | undefined {
  const entry = record(value);
  const duration = entry?.duration;
  const raw = snapshot(entry?.segments, 60);
  if (!isDuration(duration) || !raw) return;
  const segments: HighlightSegment[] = [];
  let end = 0;
  for (const item of raw) {
    const segment = record(item);
    if (!segment) return;
    const { t0, t1 } = segment;
    const label = bounded(segment.label, 20);
    const note = bounded(segment.note, 80);
    if (typeof t0 !== 'number' || typeof t1 !== 'number' || !(end <= t0 && t0 < t1 && t1 <= duration) ||
        label === undefined || note === undefined) return;
    const at = segment.at;
    const moment = typeof at === 'number' && t0 <= at && at <= t1 ? at : (t0 + t1) / 2;
    segments.push({ t0, t1, at: moment, label, note, targets: copyTargets(segment.targets) });
    end = t1;
  }
  return { duration, segments };
}

export const isDemoName = (value: string) => value.length > 0 && !/[^a-z0-9-]/.test(value);

function dimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function readVideo(value: unknown): HighlightVideo | undefined {
  const entry = record(value);
  if (!entry) return;
  const { file, duration, width, height } = entry;
  const credit = bounded(entry.credit, 120);
  if (typeof file !== 'string' || file.length > 128 || !file.endsWith('.mp4') || !isDemoName(file.slice(0, -4)) ||
      !isDuration(duration) || !dimension(width) || !dimension(height) || credit === undefined) return;
  const video: HighlightVideo = { file, duration, width, height, credit };
  const source = bounded(entry.source, 2048);
  if (source?.startsWith('https://commons.wikimedia.org/')) video.source = new URL(source).href;
  return video;
}

/** A highlight file's text → the file (`parseHighlightText`, then `validateHighlight`). */
export function parseHighlightFile(text: string): HighlightFile {
  return validateHighlight(parseHighlightText(text));
}


export function resolveHighlight(file: HighlightFile, catalog: Catalog): ResolvedHighlight {
  const unknown: string[] = [];
  const groupVals = new Map<string, number>();
  const muscleVals = new Map<string, number>();
  const sidedVals = new Map<string, number>(); // '<id>:<Side>'

  for (const [key, raw] of Object.entries(file.targets)) {
    const value = clamp01(raw);
    if (key.startsWith('group:')) {
      const gid = key.slice('group:'.length);
      if (catalog.groups.some((g) => g.id === gid)) groupVals.set(gid, value);
      else unknown.push(key);
      continue;
    }
    const { id, side } = parseKey(key);
    const muscle = catalog.byId(id);
    if (!muscle || (side !== null && (!isSide(side) || !muscle.meshes[side]))) {
      unknown.push(key);
    } else if (side === null) muscleVals.set(id, value);
    else sidedVals.set(makeKey(id, side), value);
  }

  const intensities = new Map<string, number>();
  for (const m of catalog.muscles) {
    for (const side of SIDES) {
      if (!m.meshes[side]) continue;
      const k = makeKey(m.id, side);
      const v = sidedVals.get(k) ?? muscleVals.get(m.id) ?? groupVals.get(m.group);
      if (v !== undefined) intensities.set(k, v);
    }
  }
  return { intensities, unknown };
}
