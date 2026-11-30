import { open, rm, type FileHandle } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { redact } from './redact.ts';

export interface IncomingVideo {
  fileId: string;
  fileSize: number | null;
  caption: string;
}

export interface Incoming {
  updateId: number;
  chatId: number;
  allowedCheck: { from?: { id: number }; chat: { type: string } };
  kind: 'video' | 'command' | 'other';
  command?: string;
  video?: IncomingVideo;
  senderId: number | null;
}

export interface Telegram {
  /** Long poll (50 s) for new messages from `offset`. */
  poll(offset: number, signal: AbortSignal): Promise<Incoming[]>;
  send(chatId: number, text: string): Promise<void>;
  /** Downloads to `destPath` (must not exist yet); throws `TooBigError` past `maxBytes`. */
  download(fileId: string, destPath: string, maxBytes: number): Promise<void>;
}

/** The file is larger than allowed (declared by Telegram, by the server, or counted while streaming). */
export class TooBigError extends Error {
  constructor() {
    super('影片超過大小上限');
    this.name = 'TooBigError';
  }
}

/**
 * A Bot API failure. The message names the method and the HTTP status (or a network error code)
 * only: it is built without the request URL, which contains the token, and carries no `cause`.
 */
export class TelegramError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'TelegramError';
    this.status = status;
  }
}

const API = 'https://api.telegram.org';
const POLL_TIMEOUT_SEC = 50;
const POLL_DEADLINE_MS = (POLL_TIMEOUT_SEC + 20) * 1000;
const CALL_DEADLINE_MS = 30_000;
const DOWNLOAD_DEADLINE_MS = 5 * 60_000;
const MAX_FILE_ID = 512;
const MAX_COMMAND = 64;
const MAX_DETAIL = 200;
/** Same shape `parseConfig` enforces; checked again so the token can never alter the URL path. */
const TOKEN = /^\d+:[A-Za-z0-9_-]+$/;
/** Relative path segments of plain characters only: no `..`, query, fragment, encoding or spaces. */
const FILE_PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

type Fetch = typeof fetch;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

function fileOf(v: unknown, caption: string): IncomingVideo | null {
  if (!isObj(v)) return null;
  const id = v.file_id;
  if (typeof id !== 'string' || id === '' || id.length > MAX_FILE_ID) return null;
  const size = v.file_size;
  return { fileId: id, fileSize: isId(size) && size >= 0 ? size : null, caption };
}

/**
 * Pure: one Bot API update → what the pipeline needs. `message.video`, `message.video_note` and a
 * `message.document` whose `mime_type` starts with `video/` are videos; text starting with `/` is a
 * command (lower-cased, `@botname` and arguments dropped); anything else is `other`. Updates
 * without a well-formed `message` give `null`.
 */
export function parseUpdate(update: unknown): Incoming | null {
  if (!isObj(update) || !isId(update.update_id)) return null;
  const m = update.message;
  if (!isObj(m) || !isObj(m.chat) || !isId(m.chat.id) || typeof m.chat.type !== 'string') return null;

  const senderId = isObj(m.from) && isId(m.from.id) ? m.from.id : null;
  const allowedCheck: Incoming['allowedCheck'] = { chat: { type: m.chat.type } };
  if (senderId !== null) allowedCheck.from = { id: senderId };
  const head = { updateId: update.update_id, chatId: m.chat.id, allowedCheck };

  const caption = typeof m.caption === 'string' ? m.caption : '';
  const doc = isObj(m.document) && typeof m.document.mime_type === 'string' && m.document.mime_type.startsWith('video/') ? m.document : undefined;
  const video = fileOf(m.video, caption) ?? fileOf(m.video_note, caption) ?? fileOf(doc, caption);
  if (video) return { ...head, kind: 'video', video, senderId };

  if (typeof m.text === 'string' && m.text.startsWith('/')) {
    const word = (m.text.split(/\s/, 1)[0] ?? '').split('@', 1)[0] ?? '';
    return { ...head, kind: 'command', command: word.toLowerCase().slice(0, MAX_COMMAND), senderId };
  }
  return { ...head, kind: 'other', senderId };
}

/** An update that could not be read: no chat to answer and no sender, so the pipeline only skips it. */
const unreadable = (updateId: number): Incoming => ({
  updateId,
  chatId: 0,
  allowedCheck: { chat: { type: 'unknown' } },
  kind: 'other',
  senderId: null,
});

/** Text from a remote party, safe to put in an error message: secrets hidden, one short line. */
function detail(text: unknown, secrets: string[]): string {
  if (typeof text !== 'string') return '';
  const one = text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
  // Redact first, then clip: a secret across the cut must not leave a fragment behind.
  return Array.from(redact(one, secrets)).slice(0, MAX_DETAIL).join('');
}

/**
 * A fetch/stream failure as a `TelegramError`. Only an error code matching `[A-Z0-9_]` is copied;
 * `err.message` and `err.cause` are dropped, since undici may put the URL (and so the token) there.
 */
function networkError(what: string, err: unknown, timedOut: boolean): TelegramError {
  const code = isObj(err) && isObj(err.cause) && typeof err.cause.code === 'string' ? err.cause.code : '';
  const shown = /^[A-Z0-9_]{1,40}$/.test(code) ? `（${code}）` : '';
  const isTimeout = timedOut || (err instanceof Error && err.name === 'TimeoutError');
  return new TelegramError(`Telegram ${what}：${isTimeout ? '逾時' : '連線失敗'}${shown}`);
}

export interface TelegramOptions {
  fetch?: Fetch;
}

/** A Telegram adapter over built-in `fetch`, plus `getMe` for the `--check` command. */
export function createTelegram(
  token: string,
  opts: TelegramOptions = {},
): Telegram & { getMe(): Promise<{ id: number; username: string }> } {
  if (typeof token !== 'string' || !TOKEN.test(token)) throw new Error('Telegram 權杖格式不正確');
  const doFetch: Fetch = opts.fetch ?? fetch;
  const secrets = [token];

  async function request(
    method: string,
    url: string,
    init: RequestInit,
    deadlineMs: number,
    signal?: AbortSignal,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(deadlineMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      return await doFetch(url, { ...init, signal: combined, redirect: 'error' });
    } catch (err) {
      if (signal?.aborted) throw new DOMException('已停止接收訊息', 'AbortError');
      throw networkError(method, err, timeout.aborted);
    }
  }

  async function call(method: string, body: object, deadlineMs = CALL_DEADLINE_MS, signal?: AbortSignal): Promise<unknown> {
    const res = await request(
      method,
      `${API}/bot${token}/${method}`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      deadlineMs,
      signal,
    );
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      if (signal?.aborted) throw new DOMException('已停止接收訊息', 'AbortError');
      throw new TelegramError(`Telegram ${method} 失敗：HTTP ${res.status}，回應不是 JSON`, res.status);
    }
    if (!res.ok || !isObj(data) || data.ok !== true) {
      const desc = isObj(data) ? detail(data.description, secrets) : '';
      throw new TelegramError(`Telegram ${method} 失敗：HTTP ${res.status}${desc ? `（${desc}）` : ''}`, res.status);
    }
    return data.result;
  }

  return {
    async poll(offset, signal) {
      if (!isId(offset) || offset < 0) throw new TelegramError('Telegram getUpdates：offset 不正確');
      const result = await call(
        'getUpdates',
        { offset, timeout: POLL_TIMEOUT_SEC, allowed_updates: ['message'] },
        POLL_DEADLINE_MS,
        signal,
      );
      if (!Array.isArray(result)) throw new TelegramError('Telegram getUpdates 失敗：回應格式不正確');
      const out: Incoming[] = [];
      for (const u of result) {
        const parsed = parseUpdate(u);
        if (parsed) out.push(parsed);
        else if (isObj(u) && isId(u.update_id)) out.push(unreadable(u.update_id)); // keeps the offset moving
      }
      return out.sort((a, b) => a.updateId - b.updateId);
    },

    async send(chatId, text) {
      if (!isId(chatId)) throw new TelegramError('Telegram sendMessage：chat id 不正確');
      await call('sendMessage', { chat_id: chatId, text });
    },

    async download(fileId, destPath, maxBytes) {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('下載大小上限不正確');
      if (typeof destPath !== 'string' || !isAbsolute(destPath)) throw new Error('下載位置必須是絕對路徑');

      let info: unknown;
      try {
        info = await call('getFile', { file_id: fileId });
      } catch (err) {
        if (err instanceof TelegramError && err.status === 400 && /file is too big/i.test(err.message)) throw new TooBigError();
        throw err;
      }
      if (!isObj(info)) throw new TelegramError('Telegram getFile 失敗：回應格式不正確');
      if (isId(info.file_size) && info.file_size > maxBytes) throw new TooBigError();
      const filePath = info.file_path;
      if (typeof filePath !== 'string' || filePath.length > 512 || !FILE_PATH.test(filePath)) {
        throw new TelegramError('Telegram getFile 失敗：檔案路徑不正確');
      }

      const controller = new AbortController();
      const res = await request(
        'download',
        `${API}/file/bot${token}/${filePath}`,
        { method: 'GET' },
        DOWNLOAD_DEADLINE_MS,
        controller.signal,
      ).catch((err: unknown) => {
        throw err instanceof DOMException ? new TelegramError('Telegram download：已中止') : err;
      });
      if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => {});
        throw new TelegramError(`Telegram download 失敗：HTTP ${res.status}`, res.status);
      }
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) {
        controller.abort();
        await res.body.cancel().catch(() => {});
        throw new TooBigError();
      }

      const reader = res.body.getReader();
      let received = 0;
      async function* limited(): AsyncGenerator<Uint8Array> {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            received += value.byteLength;
            if (received > maxBytes) throw new TooBigError();
            yield value;
          }
        } finally {
          controller.abort(); // stops the transfer when we leave early; harmless after the end
          await reader.cancel().catch(() => {});
        }
      }

      // 'wx': never follow or replace an existing file. The file is opened before any byte is
      // streamed, so on every later failure we know it is ours and delete it.
      let fh: FileHandle;
      try {
        fh = await open(destPath, 'wx', 0o600);
      } catch (err) {
        controller.abort();
        await reader.cancel().catch(() => {});
        const code = isObj(err) && typeof err.code === 'string' && /^[A-Z]{1,20}$/.test(err.code) ? err.code : '';
        throw new Error(code === 'EEXIST' ? '下載位置已有檔案' : `無法建立下載檔案${code ? `（${code}）` : ''}`);
      }
      try {
        await pipeline(Readable.from(limited()), fh.createWriteStream());
      } catch (err) {
        await fh.close().catch(() => {}); // already closed by the stream in most cases
        await rm(destPath, { force: true }).catch(() => {});
        if (err instanceof TooBigError || err instanceof TelegramError) throw err;
        const isFs = isObj(err) && typeof err.syscall === 'string';
        throw isFs ? new Error('寫入下載檔案失敗') : networkError('download', err, false);
      }
    },

    async getMe() {
      const me = await call('getMe', {});
      if (!isObj(me) || !isId(me.id) || typeof me.username !== 'string') {
        throw new TelegramError('Telegram getMe 失敗：回應格式不正確');
      }
      return { id: me.id, username: me.username };
    },
  };
}
