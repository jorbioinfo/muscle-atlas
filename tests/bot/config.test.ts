import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG_DIR, checkConfigFile, parseConfig } from '../../bot/config.ts';

// Obviously fake values; the token is built at runtime so no token-shaped literal is committed.
const TOKEN = '123456' + ':' + 'TEST_TOKEN_NOT_REAL';
const KEY = 'TEST_API_KEY_NOT_REAL';
const minimal = { telegramToken: TOKEN, anthropicApiKey: KEY };

function errorOf(fn: () => unknown): Error {
  try {
    fn();
  } catch (e) {
    return e as Error;
  }
  throw new Error('expected a throw');
}

describe('parseConfig', () => {
  it('applies every default', () => {
    expect(parseConfig(minimal)).toEqual({
      telegramToken: TOKEN,
      anthropicApiKey: KEY,
      allowedUserId: null,
      siteUrl: 'https://jorbioinfo.github.io/muscle-atlas/',
      model: 'claude-opus-5-5',
      effort: 'high',
      maxFrames: 40,
      frameLongSide: 768,
      dailyLimit: 20,
      maxVideoBytes: 20 * 1024 * 1024,
    });
  });

  it('keeps given values', () => {
    const c = parseConfig({ ...minimal, allowedUserId: 4242, effort: 'medium', dailyLimit: 5, maxFrames: 12 });
    expect(c.allowedUserId).toBe(4242);
    expect(c.effort).toBe('medium');
    expect(c.dailyLimit).toBe(5);
    expect(c.maxFrames).toBe(12);
  });

  it('missing telegramToken names the field and leaks no other value', () => {
    const e = errorOf(() => parseConfig({ anthropicApiKey: KEY, siteUrl: 'https://example.test/x/' }));
    expect(e.message).toContain('telegramToken');
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain('example.test');
  });

  it('a bad field never echoes its own value', () => {
    const bad = 'NOT A TOKEN ' + KEY;
    const e = errorOf(() => parseConfig({ ...minimal, telegramToken: bad }));
    expect(e.message).toContain('telegramToken');
    expect(e.message).not.toContain(bad);
    expect(e.message).not.toContain(KEY);
  });

  it('a key with whitespace or control characters is refused without echo', () => {
    const e = errorOf(() => parseConfig({ ...minimal, anthropicApiKey: KEY + '\r\nX-Evil: 1' }));
    expect(e.message).toContain('anthropicApiKey');
    expect(e.message).not.toContain(KEY);
  });

  it.each([
    ['not an object', null],
    ['an array', []],
    ['a string', 'x'],
  ])('refuses %s', (_label, value) => {
    expect(() => parseConfig(value)).toThrow(/設定檔/);
  });

  it.each([
    ['allowedUserId', 'abc'],
    ['allowedUserId', -5],
    ['allowedUserId', 1.5],
    ['siteUrl', 'javascript:alert(1)'],
    ['siteUrl', 'http://example.com/'],
    ['effort', 'turbo'],
    ['maxFrames', 0],
    ['maxFrames', 1000],
    ['frameLongSide', Number.NaN],
    ['dailyLimit', 0],
    ['dailyLimit', 2.5],
    ['maxVideoBytes', 100 * 1024 * 1024],
    ['model', ''],
  ])('refuses a bad %s', (field, value) => {
    const e = errorOf(() => parseConfig({ ...minimal, [field]: value }));
    expect(e.message).toContain(field);
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain(TOKEN);
  });

  it('allows a local http site for testing', () => {
    expect(parseConfig({ ...minimal, siteUrl: 'http://localhost:5173/' }).siteUrl).toBe('http://localhost:5173/');
  });
});

describe('checkConfigFile', () => {
  it('passes for owner-only 0600', () => {
    expect(() => checkConfigFile({ mode: 0o100600, uid: 501 }, 501)).not.toThrow();
  });
  it('throws when group or others can read', () => {
    expect(() => checkConfigFile({ mode: 0o100644, uid: 501 }, 501)).toThrow(/chmod 600/);
    expect(() => checkConfigFile({ mode: 0o100640, uid: 501 }, 501)).toThrow();
    expect(() => checkConfigFile({ mode: 0o100601, uid: 501 }, 501)).toThrow();
  });
  it('throws when another user owns the file', () => {
    expect(() => checkConfigFile({ mode: 0o100600, uid: 0 }, 501)).toThrow();
  });
  it('throws for something that is not a regular file', () => {
    expect(() => checkConfigFile({ mode: 0o040700, uid: 501 }, 501)).toThrow();
  });
});

describe('CONFIG_DIR', () => {
  it('is ~/.muscle-atlas-bot', () => {
    expect(CONFIG_DIR).toBe(join(homedir(), '.muscle-atlas-bot'));
  });
});

describe('parseConfig siteUrl normalisation (fix round 1)', () => {
  it('refuses a control character even where the URL parser would strip it', () => {
    const e = errorOf(() => parseConfig({ ...minimal, siteUrl: String.fromCharCode(1) + 'https://evil.example/' }));
    expect(e.message).toContain('siteUrl');
    expect(e.message).not.toContain('evil.example');
  });
  it('returns the parsed href', () => {
    expect(parseConfig({ ...minimal, siteUrl: 'https://Example.test' }).siteUrl).toBe('https://example.test/');
  });
});

describe('parseConfig unknown keys (M6)', () => {
  it('a typo such as daily_limit is refused, naming the key and never its value', () => {
    const e = errorOf(() => parseConfig({ ...minimal, daily_limit: 5 }));
    expect(e.message).toContain('daily_limit');
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain(TOKEN);
    expect(e.message).not.toMatch(/\b5\b/);
  });

  it('a string value under an unknown key is never echoed', () => {
    const e = errorOf(() => parseConfig({ ...minimal, anthropicKey: KEY }));
    expect(e.message).toContain('anthropicKey');
    expect(e.message).not.toContain(KEY);
  });

  it('a key that does not look like a setting name (e.g. a pasted secret) is not echoed either', () => {
    for (const odd of [TOKEN, KEY + '-' + 'x'.repeat(20), 'x'.repeat(40), '__proto__', 'a b']) {
      const e = errorOf(() => parseConfig(JSON.parse(JSON.stringify({ ...minimal }).replace(/}$/, `,${JSON.stringify(odd)}:1}`))));
      expect(e.message).toMatch(/不認得的欄位/);
      expect(e.message).not.toContain(odd);
    }
  });

  it('every key of bot/config.example.json is known', async () => {
    const { readFile } = await import('node:fs/promises');
    const example = JSON.parse(await readFile(new URL('../../bot/config.example.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(() => parseConfig({ ...example, ...minimal })).not.toThrow();
  });
});

describe('parseConfig siteUrl must be a plain site root (M8)', () => {
  it.each(['https://example.test/site/?a=1', 'https://example.test/#x', 'https://example.test/?', 'https://example.test/#'])(
    'refuses %s',
    (siteUrl) => {
      const e = errorOf(() => parseConfig({ ...minimal, siteUrl }));
      expect(e.message).toContain('siteUrl');
      expect(e.message).not.toContain('example.test');
    },
  );
});
