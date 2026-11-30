import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../../bot/config.ts';
import { StartupError, findTool, findTools, loadConfigFile, type ConfigFileDeps } from '../../bot/startup.ts';

// Built at runtime so no token- or key-shaped literal is committed.
const TOKEN = '123456' + ':' + 'TEST' + '_TOKEN_NOT_REAL';
const KEY = 'TEST' + '_API_KEY_NOT_REAL';

describe('loadConfigFile', () => {
  let dir: string;
  let path: string;
  const fsAt = (over: Partial<ConfigFileDeps> = {}): ConfigFileDeps => ({
    stat: (p) => statSync(p),
    read: (p) => readFileSync(p, 'utf8'),
    uid: process.getuid!(),
    ...over,
  });
  const failure = (fn: () => unknown): StartupError => {
    try {
      fn();
    } catch (err) {
      expect(err).toBeInstanceOf(StartupError);
      return err as StartupError;
    }
    throw new Error('did not throw');
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'startup-test-'));
    path = join(dir, 'config.json');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('a good 600 file loads, with defaults', async () => {
    await writeFile(path, JSON.stringify({ telegramToken: TOKEN, anthropicApiKey: KEY, allowedUserId: 42 }), { mode: 0o600 });
    const cfg = loadConfigFile(path, fsAt());
    expect(cfg).toMatchObject({ telegramToken: TOKEN, anthropicApiKey: KEY, allowedUserId: 42, model: 'claude-opus-5-5' });
  });

  it('a UTF-8 BOM is accepted', async () => {
    await writeFile(path, '﻿' + JSON.stringify({ telegramToken: TOKEN, anthropicApiKey: KEY }), { mode: 0o600 });
    expect(loadConfigFile(path, fsAt()).allowedUserId).toBeNull();
  });

  it('missing file: says where to put it and how to chmod it', () => {
    const e = failure(() => loadConfigFile(path, fsAt()));
    expect(e.message).toContain('找不到設定檔');
    expect(e.message).toContain('bot/config.example.json');
    expect(e.message).toContain(`chmod 600 ${path}`);
  });

  it('a file others can read is refused, without reading it', async () => {
    await writeFile(path, JSON.stringify({ telegramToken: TOKEN, anthropicApiKey: KEY }), { mode: 0o644 });
    await chmod(path, 0o644);
    let read = false;
    const e = failure(() =>
      loadConfigFile(
        path,
        fsAt({
          read: () => {
            read = true;
            return '';
          },
        }),
      ),
    );
    expect(e.message).toContain('chmod 600');
    expect(read).toBe(false);
  });

  it('a file owned by someone else is refused', async () => {
    await writeFile(path, '{}', { mode: 0o600 });
    const e = failure(() => loadConfigFile(path, fsAt({ uid: process.getuid!() + 1 })));
    expect(e.message).toContain('必須屬於');
  });

  it('a symlink is judged by its target (statSync, not lstatSync)', async () => {
    const target = join(dir, 'real.json');
    await writeFile(target, JSON.stringify({ telegramToken: TOKEN, anthropicApiKey: KEY }), { mode: 0o644 });
    await chmod(target, 0o644);
    await symlink(target, path);
    const e = failure(() => loadConfigFile(path, fsAt()));
    expect(e.message).toContain('chmod 600');
    await chmod(target, 0o600);
    expect(loadConfigFile(path, fsAt()).telegramToken).toBe(TOKEN);
  });

  it('a directory is refused', () => {
    const e = failure(() => loadConfigFile(dir, fsAt()));
    expect(e.message).toContain('一般檔案');
  });

  it('a JSON syntax error prints a fixed message, never the file text', async () => {
    // V8's own message would quote this text, secrets included.
    const text = `{ "telegramToken": "${TOKEN}", "anthropicApiKey": "${KEY}", }`;
    await writeFile(path, text, { mode: 0o600 });
    let v8 = '';
    try {
      JSON.parse(text);
    } catch (err) {
      v8 = (err as Error).message;
    }
    const e = failure(() => loadConfigFile(path, fsAt()));
    expect(e.message).toContain('不是正確的 JSON 格式');
    expect(e.message).not.toContain(TOKEN);
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain(v8);
    expect(e.cause).toBeUndefined();
  });

  it('an invalid field names the field only, never the value', async () => {
    await writeFile(path, JSON.stringify({ telegramToken: KEY, anthropicApiKey: TOKEN + ' x' }), { mode: 0o600 });
    const e = failure(() => loadConfigFile(path, fsAt()));
    expect(e.message).toContain('telegramToken');
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain(TOKEN);
  });

  it('an oversized file is refused before reading', async () => {
    await writeFile(path, '{}', { mode: 0o600 });
    const e = failure(() => loadConfigFile(path, fsAt({ stat: () => ({ mode: 0o100600, uid: process.getuid!(), size: 1e6 }) })));
    expect(e.message).toContain('太大');
  });
});

describe('bot/config.example.json', () => {
  const examplePath = join(import.meta.dirname, '../../bot/config.example.json');

  it('holds placeholders only: as shipped it is rejected, and nothing in it is token- or key-shaped', async () => {
    const text = await readFile(examplePath, 'utf8');
    expect(text).not.toMatch(/\d{5,}:[\w-]{20,}/);
    expect(text).not.toMatch(new RegExp('sk' + '-ant-')); // built at runtime: keeps the repo-wide secret grep clean
    const json = JSON.parse(text) as Record<string, unknown>;
    expect(() => parseConfig(json)).toThrow(/telegramToken/);
    expect(json.allowedUserId).toBeNull();
  });

  it('with real-shaped values filled in, every other field is valid and equals the defaults', async () => {
    const json = JSON.parse(await readFile(examplePath, 'utf8')) as Record<string, unknown>;
    const filled = parseConfig({ ...json, telegramToken: TOKEN, anthropicApiKey: KEY });
    expect(filled).toEqual(parseConfig({ telegramToken: TOKEN, anthropicApiKey: KEY }));
  });
});

describe('findTool / findTools', () => {
  it('searches absolute PATH dirs, then the Homebrew locations; skips relative dirs', () => {
    const seen: string[] = [];
    const isExe = (p: string) => {
      seen.push(p);
      return p === '/usr/local/bin/ffmpeg';
    };
    expect(findTool('ffmpeg', `.:bin:/custom/bin`, isExe)).toBe('/usr/local/bin/ffmpeg');
    expect(seen).toEqual(['/custom/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
  });

  it('missing tools give an install hint', () => {
    expect(() => findTools('/nowhere', () => false)).toThrow(/brew install ffmpeg/);
    const only = (p: string) => p === '/opt/homebrew/bin/ffmpeg';
    expect(() => findTools(undefined, only)).toThrow(/ffprobe/);
    expect(findTools(undefined, (p) => p.startsWith('/opt/homebrew/bin/'))).toEqual({
      ffmpeg: '/opt/homebrew/bin/ffmpeg',
      ffprobe: '/opt/homebrew/bin/ffprobe',
    });
  });
});
