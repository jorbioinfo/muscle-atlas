import { validateHighlight, type HighlightFile } from './highlight.ts';

// 連結格式：網址 # 後面的 `h=1.<payload>`；payload 為 UTF-8 JSON 經 deflate-raw 壓縮後的 base64url（無補位）。
// 純模組：瀏覽器與 Node 24 共用（不用 Buffer、不 import node:）。
export const LINK_PARAM = 'h';
export const LINK_VERSION = '1';
export const MAX_INFLATED_BYTES = 65536;

const UNREADABLE = '連結裡的分析結果讀不出來，連結可能不完整，請重新複製整個連結';
const TOO_LARGE = '連結裡的分析結果太大，無法讀取';
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Preserve legacy key order and append the optional, shareable analysis fields. */
function stableJson(file: HighlightFile): string {
  const valid = validateHighlight(file);
  const targets = Object.fromEntries(
    Object.entries(valid.targets).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const ordered: Record<string, unknown> = { version: valid.version };
  if (valid.title !== undefined) ordered.title = valid.title;
  ordered.targets = targets;
  for (const key of ['summary', 'priorities', 'confidence', 'timeline'] as const) {
    if (valid[key] !== undefined) ordered[key] = valid[key];
  }
  return JSON.stringify(ordered);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  if (!BASE64URL.test(text) || text.length % 4 === 1) throw new Error(UNREADABLE);
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Inflates, giving up as soon as the output passes `MAX_INFLATED_BYTES`. */
async function inflateCapped(bytes: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_INFLATED_BYTES) {
        void reader.cancel().catch(() => {});
        throw new Error(TOO_LARGE);
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof Error && e.message === TOO_LARGE) throw e;
    throw new Error(UNREADABLE);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** A highlight file → the URL fragment `h=1.<payload>` (no leading `#`). */
export async function encodeHighlightFragment(file: HighlightFile): Promise<string> {
  const json = new TextEncoder().encode(stableJson(file));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const deflated = new Uint8Array(await new Response(stream).arrayBuffer());
  return `${LINK_PARAM}=${LINK_VERSION}.${toBase64Url(deflated)}`;
}

/**
 * A location hash (with or without `#`, possibly with other `&` entries) → the highlight file in
 * its `h=` entry, or null when there is none. Throws a Chinese message when the entry is unreadable.
 */
export async function decodeHighlightFragment(hash: string): Promise<HighlightFile | null> {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  const prefix = `${LINK_PARAM}=`;
  const entry = body.split('&').find((part) => part.startsWith(prefix));
  if (entry === undefined) return null;

  const value = entry.slice(prefix.length);
  const dot = value.indexOf('.');
  if (dot === -1 || value.slice(0, dot) !== LINK_VERSION) {
    throw new Error('這個連結的格式太新或不正確，請更新網頁後再試，或重新產生連結');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('此瀏覽器無法讀取連結裡的分析結果，請更新瀏覽器後再試');
  }

  let deflated: Uint8Array;
  try {
    deflated = fromBase64Url(value.slice(dot + 1));
  } catch {
    throw new Error(UNREADABLE);
  }
  const inflated = await inflateCapped(deflated);

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inflated));
  } catch {
    throw new Error(UNREADABLE);
  }
  try {
    return validateHighlight(parsed);
  } catch (e) {
    throw new Error(`連結裡的分析結果有誤：${e instanceof Error ? e.message : String(e)}`);
  }
}

/** `siteUrl` with exactly one trailing slash, then `#` and the fragment. */
export async function buildHighlightUrl(siteUrl: string, file: HighlightFile): Promise<string> {
  const base = siteUrl.replace(/\/+$/, '') + '/';
  return `${base}#${await encodeHighlightFragment(file)}`;
}
