import { homedir } from 'node:os';
import { join } from 'node:path';
import type { BotConfig } from './types.ts';

/** Where the owner keeps config.json and the bot's state; outside the repo. */
export const CONFIG_DIR = join(homedir(), '.muscle-atlas-bot');

const EFFORTS: readonly BotConfig['effort'][] = ['low', 'medium', 'high', 'xhigh', 'max'];
const TELEGRAM_FILE_LIMIT = 20 * 1024 * 1024; // the Bot API downloads nothing larger

const DEFAULTS = {
  allowedUserId: null,
  siteUrl: 'https://jorbioinfo.github.io/muscle-atlas/',
  model: 'claude-opus-5-5',
  effort: 'high',
  maxFrames: 40,
  frameLongSide: 768,
  dailyLimit: 20,
  maxVideoBytes: TELEGRAM_FILE_LIMIT,
} as const satisfies Partial<BotConfig>;

// Messages name the field only. A value is never echoed: it may be a secret pasted in the wrong place.
const bad = (field: string, rule: string) => new Error(`設定檔的「${field}」不正確：${rule}`);

/** `<digits>:<letters, digits, _ or ->`: also keeps the token from altering the Bot API URL path. */
const TOKEN = /^\d+:[A-Za-z0-9_-]+$/;
/** Visible ASCII only: the key goes into an HTTP header. */
const HEADER_SAFE = /^[\x21-\x7e]+$/;
const MODEL = /^[A-Za-z0-9._:-]+$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Every key config.json may have. Anything else is refused: a typo must not leave a default in place. */
const KNOWN_KEYS: ReadonlySet<string> = new Set<keyof BotConfig>([
  'telegramToken',
  'anthropicApiKey',
  'allowedUserId',
  'siteUrl',
  'model',
  'effort',
  'maxFrames',
  'frameLongSide',
  'dailyLimit',
  'maxVideoBytes',
]);
/** A key shown back to the owner must look like a setting name: short, letters/digits/_ only. A
 * longer or odder key may be a token or key pasted in the wrong place, so it is never echoed. */
const SHOWABLE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;

function rejectUnknownKeys(obj: Record<string, unknown>): void {
  for (const key of Object.keys(obj)) {
    if (KNOWN_KEYS.has(key)) continue;
    const rule = '請檢查拼字（大小寫也要一樣，例如 dailyLimit），或刪掉這一項';
    throw new Error(
      SHOWABLE_KEY.test(key)
        ? `設定檔有不認得的欄位「${key}」：${rule}`
        : `設定檔有一個不認得的欄位（名稱看起來不像設定項目，可能是貼錯位置的權杖或金鑰，所以不顯示）：${rule}`,
    );
  }
}

function requiredString(obj: Record<string, unknown>, field: string, pattern: RegExp, rule: string): string {
  const v = obj[field];
  if (v === undefined) throw bad(field, '缺少這一項');
  if (typeof v !== 'string' || !pattern.test(v)) throw bad(field, rule);
  return v;
}

function integer(obj: Record<string, unknown>, field: keyof typeof DEFAULTS, min: number, max: number): number {
  const v = obj[field];
  if (v === undefined) return DEFAULTS[field] as number;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) {
    throw bad(field, `必須是 ${min} 到 ${max} 之間的整數`);
  }
  return v;
}

function siteUrl(obj: Record<string, unknown>): string {
  const v = obj.siteUrl;
  if (v === undefined) return DEFAULTS.siteUrl;
  const rule = '必須是 https 網址（本機測試可用 http://localhost）';
  if (typeof v !== 'string' || /[\s\p{Cc}]/u.test(v)) throw bad('siteUrl', rule);
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw bad('siteUrl', rule);
  }
  const ok = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
  if (!ok || url.username !== '' || url.password !== '') throw bad('siteUrl', rule);
  // The analysis link is `<siteUrl>#h=…`: a query or fragment (even an empty `?` or `#`) breaks it.
  if (url.search !== '' || url.hash !== '' || url.href.includes('?') || url.href.includes('#')) {
    throw bad('siteUrl', '必須是網站本身的網址，不能有 ? 或 # 以及後面的部分');
  }
  return url.href; // the parsed form, not the raw text
}

/** Pure: the bot's settings from parsed config.json, with defaults; throws a Chinese message naming the bad field. */
export function parseConfig(json: unknown): BotConfig {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new Error('設定檔格式錯誤：最外層必須是物件');
  }
  const obj = json as Record<string, unknown>;
  rejectUnknownKeys(obj);

  const telegramToken = requiredString(obj, 'telegramToken', TOKEN, '必須是 BotFather 給的完整權杖');
  const anthropicApiKey = requiredString(obj, 'anthropicApiKey', HEADER_SAFE, '必須是不含空白的金鑰');

  let allowedUserId: number | null = DEFAULTS.allowedUserId;
  const uid = obj.allowedUserId;
  if (uid !== undefined && uid !== null) {
    if (typeof uid !== 'number' || !Number.isSafeInteger(uid) || uid <= 0) {
      throw bad('allowedUserId', '必須是正整數，或用 null 表示配對模式');
    }
    allowedUserId = uid;
  }

  let model: string = DEFAULTS.model;
  if (obj.model !== undefined) {
    if (typeof obj.model !== 'string' || !MODEL.test(obj.model)) throw bad('model', '必須是模型名稱');
    model = obj.model;
  }

  let effort: BotConfig['effort'] = DEFAULTS.effort;
  if (obj.effort !== undefined) {
    if (!EFFORTS.includes(obj.effort as BotConfig['effort'])) throw bad('effort', `必須是 ${EFFORTS.join('、')} 其中之一`);
    effort = obj.effort as BotConfig['effort'];
  }

  return {
    telegramToken,
    anthropicApiKey,
    allowedUserId,
    siteUrl: siteUrl(obj),
    model,
    effort,
    maxFrames: integer(obj, 'maxFrames', 8, 100),
    frameLongSide: integer(obj, 'frameLongSide', 128, 1568),
    dailyLimit: integer(obj, 'dailyLimit', 1, 1000),
    maxVideoBytes: integer(obj, 'maxVideoBytes', 1, TELEGRAM_FILE_LIMIT),
  };
}

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;

/**
 * Throws unless the config file is a regular file owned by the user running the bot and nobody
 * else can read or write it (`mode & 0o077 === 0`). The file holds the token and the API key.
 */
export function checkConfigFile(stat: { mode: number; uid: number }, processUid: number): void {
  const where = join(CONFIG_DIR, 'config.json');
  if ((stat.mode & S_IFMT) !== S_IFREG) throw new Error(`${where} 必須是一般檔案`);
  if (stat.uid !== processUid) throw new Error(`${where} 必須屬於目前執行機器人的使用者`);
  if ((stat.mode & 0o077) !== 0) {
    throw new Error(`${where} 其他人也能讀寫，請先執行 chmod 600 ${where}`);
  }
}
