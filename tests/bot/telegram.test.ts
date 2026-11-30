import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooBigError, createTelegram, parseUpdate } from '../../bot/telegram.ts';

// Built at runtime so no token-shaped literal is committed.
const TOKEN = '123456' + ':' + 'TEST' + '_TOKEN_NOT_REAL';

type Call = { url: string; body: unknown };

/** A fake `fetch` answering from a list of handlers in order; records each call. */
function fakeFetch(handlers: ((url: string, init?: RequestInit) => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    calls.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const h = handlers[calls.length - 1];
    if (!h) throw new Error('unexpected request');
    return h(url, init);
  };
  return { fn: fn as typeof fetch, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A body that yields `chunks` chunks of `size` bytes each. */
function streamOf(chunks: number, size: number): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    pull(c) {
      if (sent >= chunks) return c.close();
      sent += 1;
      c.enqueue(new Uint8Array(size).fill(7));
    },
  });
}

const msg = (message: object, updateId = 10) => ({ update_id: updateId, message });
const base = { message_id: 1, from: { id: 42 }, chat: { id: 42, type: 'private' } };

describe('parseUpdate', () => {
  it('maps message.video to a video with id, size and caption', () => {
    const u = parseUpdate(msg({ ...base, video: { file_id: 'VID', file_size: 1234 }, caption: '左手先' }));
    expect(u).toEqual({
      updateId: 10,
      chatId: 42,
      allowedCheck: { from: { id: 42 }, chat: { type: 'private' } },
      kind: 'video',
      video: { fileId: 'VID', fileSize: 1234, caption: '左手先' },
      senderId: 42,
    });
  });

  it('maps video_note to a video (no caption → empty string)', () => {
    const u = parseUpdate(msg({ ...base, video_note: { file_id: 'NOTE', file_size: 99 } }));
    expect(u?.kind).toBe('video');
    expect(u?.video).toEqual({ fileId: 'NOTE', fileSize: 99, caption: '' });
  });

  it('maps a video/mp4 document to a video; missing size → null', () => {
    const u = parseUpdate(msg({ ...base, document: { file_id: 'DOC', mime_type: 'video/mp4' }, caption: 'x' }));
    expect(u?.kind).toBe('video');
    expect(u?.video).toEqual({ fileId: 'DOC', fileSize: null, caption: 'x' });
  });

  it('maps an application/pdf document to other', () => {
    const u = parseUpdate(msg({ ...base, document: { file_id: 'PDF', mime_type: 'application/pdf' } }));
    expect(u?.kind).toBe('other');
    expect(u?.video).toBeUndefined();
  });

  it('maps /start to a command (bot-name suffix and arguments dropped)', () => {
    expect(parseUpdate(msg({ ...base, text: '/start' }))).toMatchObject({ kind: 'command', command: '/start' });
    expect(parseUpdate(msg({ ...base, text: '/Help@SomeBot now' }))).toMatchObject({ kind: 'command', command: '/help' });
  });

  it('maps plain text and stickers to other', () => {
    expect(parseUpdate(msg({ ...base, text: 'hi' }))?.kind).toBe('other');
    expect(parseUpdate(msg({ ...base, sticker: { file_id: 'S' } }))?.kind).toBe('other');
  });

  it('returns null for an update without message (edited_message only)', () => {
    expect(parseUpdate({ update_id: 11, edited_message: { ...base, text: 'x' } })).toBeNull();
  });

  it('returns null for malformed input', () => {
    expect(parseUpdate(null)).toBeNull();
    expect(parseUpdate('x')).toBeNull();
    expect(parseUpdate({ update_id: 'x', message: base })).toBeNull();
    expect(parseUpdate({ update_id: 1, message: { from: { id: 1 } } })).toBeNull(); // no chat
  });

  it('a message without a sender has no from and senderId null', () => {
    const u = parseUpdate(msg({ message_id: 1, chat: { id: -100, type: 'channel' }, text: '/start' }));
    expect(u?.senderId).toBeNull();
    expect(u?.allowedCheck).toEqual({ chat: { type: 'channel' } });
  });

  it('a video with a bad file_id is not a video', () => {
    expect(parseUpdate(msg({ ...base, video: { file_id: '' } }))?.kind).toBe('other');
    expect(parseUpdate(msg({ ...base, video: { file_id: 5 } }))?.kind).toBe('other');
  });
});

describe('createTelegram', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tg-test-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('poll asks getUpdates for messages only with a 50 s long poll', async () => {
    const f = fakeFetch([() => json({ ok: true, result: [msg({ ...base, text: '/start' }, 7)] })]);
    const tg = createTelegram(TOKEN, { fetch: f.fn });
    const got = await tg.poll(7, new AbortController().signal);
    expect(f.calls[0]?.url.endsWith('/getUpdates')).toBe(true);
    expect(f.calls[0]?.body).toEqual({ offset: 7, timeout: 50, allowed_updates: ['message'] });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ updateId: 7, kind: 'command', command: '/start' });
  });

  it('poll keeps an update it cannot read as an unanswerable "other" so the offset still advances', async () => {
    const f = fakeFetch([() => json({ ok: true, result: [{ update_id: 9, edited_message: base }] })]);
    const got = await createTelegram(TOKEN, { fetch: f.fn }).poll(0, new AbortController().signal);
    expect(got).toEqual([
      { updateId: 9, chatId: 0, allowedCheck: { chat: { type: 'unknown' } }, kind: 'other', senderId: null },
    ]);
  });

  it('send posts the chat id and text', async () => {
    const f = fakeFetch([() => json({ ok: true, result: {} })]);
    await createTelegram(TOKEN, { fetch: f.fn }).send(42, '你好');
    expect(f.calls[0]?.url.endsWith('/sendMessage')).toBe(true);
    expect(f.calls[0]?.body).toMatchObject({ chat_id: 42, text: '你好' });
  });

  it('an HTTP 401 error message does not contain the token', async () => {
    const f = fakeFetch([() => json({ ok: false, error_code: 401, description: 'Unauthorized' }, 401)]);
    const err = await createTelegram(TOKEN, { fetch: f.fn })
      .send(42, 'x')
      .then(
        () => new Error('expected a rejection'),
        (e: unknown) => e as Error,
      );
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('401');
    expect(err.message).not.toContain(TOKEN);
    expect(err.message).not.toContain('api.telegram.org');
    expect(JSON.stringify(err, Object.getOwnPropertyNames(err))).not.toContain(TOKEN.split(':')[1]);
  });

  it('a long error description is redacted before it is clipped (no token fragment survives)', async () => {
    const f = fakeFetch([() => json({ ok: false, error_code: 400, description: 'x'.repeat(185) + TOKEN }, 400)]);
    const err = await createTelegram(TOKEN, { fetch: f.fn })
      .send(42, 'x')
      .then(
        () => new Error('expected a rejection'),
        (e: unknown) => e as Error,
      );
    expect(err.message).not.toContain(TOKEN.slice(0, 11));
    expect(err.message).toContain('[已隱藏]');
  });

  it('a network failure whose text includes the URL is reported without it', async () => {
    const f = fakeFetch([
      (url) => {
        throw new TypeError(`fetch failed: ${url}`);
      },
    ]);
    const err = await createTelegram(TOKEN, { fetch: f.fn })
      .send(42, 'x')
      .then(
        () => new Error('expected a rejection'),
        (e: unknown) => e as Error,
      );
    expect(err.message).not.toContain(TOKEN);
    expect(err.message).not.toContain(TOKEN.split(':')[1]);
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });

  it('download: declared size over the limit → TooBigError and no second request', async () => {
    const f = fakeFetch([() => json({ ok: true, result: { file_id: 'F', file_size: 2000, file_path: 'videos/a.mp4' } })]);
    const dest = join(dir, 'video.mp4');
    await expect(createTelegram(TOKEN, { fetch: f.fn }).download('F', dest, 1000)).rejects.toBeInstanceOf(TooBigError);
    expect(f.calls).toHaveLength(1);
    await expect(stat(dest)).rejects.toThrow();
  });

  it('download: getFile "file is too big" → TooBigError', async () => {
    const f = fakeFetch([
      () => json({ ok: false, error_code: 400, description: 'Bad Request: file is too big' }, 400),
    ]);
    await expect(
      createTelegram(TOKEN, { fetch: f.fn }).download('F', join(dir, 'v.mp4'), 1000),
    ).rejects.toBeInstanceOf(TooBigError);
  });

  it('download: stream exceeding the limit mid-way → TooBigError and no file left', async () => {
    const f = fakeFetch([
      () => json({ ok: true, result: { file_id: 'F', file_path: 'videos/a.mp4' } }), // no declared size
      () => new Response(streamOf(10, 300)),
    ]);
    const dest = join(dir, 'video.mp4');
    await expect(createTelegram(TOKEN, { fetch: f.fn }).download('F', dest, 1000)).rejects.toBeInstanceOf(TooBigError);
    await expect(stat(dest)).rejects.toThrow();
  });

  it('download: Content-Length over the limit → TooBigError and no file left', async () => {
    const f = fakeFetch([
      () => json({ ok: true, result: { file_id: 'F', file_size: 10, file_path: 'videos/a.mp4' } }),
      () => new Response(streamOf(1, 10), { headers: { 'content-length': '5000' } }),
    ]);
    const dest = join(dir, 'video.mp4');
    await expect(createTelegram(TOKEN, { fetch: f.fn }).download('F', dest, 1000)).rejects.toBeInstanceOf(TooBigError);
    await expect(stat(dest)).rejects.toThrow();
  });

  it('download: HTTP error on the file → error without the token, no file left', async () => {
    const f = fakeFetch([
      () => json({ ok: true, result: { file_id: 'F', file_size: 10, file_path: 'videos/a.mp4' } }),
      () => new Response('nope', { status: 404 }),
    ]);
    const dest = join(dir, 'video.mp4');
    const err = await createTelegram(TOKEN, { fetch: f.fn })
      .download('F', dest, 1000)
      .then(
        () => new Error('expected a rejection'),
        (e: unknown) => e as Error,
      );
    expect(err.message).toContain('404');
    expect(err.message).not.toContain(TOKEN);
    await expect(stat(dest)).rejects.toThrow();
  });

  it('download: writes the file (mode 600) when within the limit', async () => {
    const f = fakeFetch([
      () => json({ ok: true, result: { file_id: 'F', file_size: 900, file_path: 'videos/a.mp4' } }),
      () => new Response(streamOf(3, 300)),
    ]);
    const dest = join(dir, 'video.mp4');
    await createTelegram(TOKEN, { fetch: f.fn }).download('F', dest, 1000);
    expect((await readFile(dest)).length).toBe(900);
    expect((await stat(dest)).mode & 0o777).toBe(0o600);
    expect(f.calls[1]?.url).toContain('/file/bot');
    expect(f.calls[1]?.url.endsWith('/videos/a.mp4')).toBe(true);
  });

  it('download: refuses a file_path that could change the URL', async () => {
    for (const bad of ['../etc/x', 'videos/../../x', 'a?b', 'a#b', '/abs', 'a b']) {
      const f = fakeFetch([() => json({ ok: true, result: { file_id: 'F', file_size: 1, file_path: bad } })]);
      await expect(createTelegram(TOKEN, { fetch: f.fn }).download('F', join(dir, 'v.mp4'), 1000)).rejects.toThrow();
      expect(f.calls).toHaveLength(1);
    }
  });

  it('download: never overwrites or deletes an existing file at destPath', async () => {
    const dest = join(dir, 'video.mp4');
    await writeFile(dest, 'keep');
    const f = fakeFetch([
      () => json({ ok: true, result: { file_id: 'F', file_size: 4, file_path: 'videos/a.mp4' } }),
      () => new Response(streamOf(1, 4)),
    ]);
    await expect(createTelegram(TOKEN, { fetch: f.fn }).download('F', dest, 1000)).rejects.toThrow();
    expect(await readFile(dest, 'utf8')).toBe('keep');
  });
});
