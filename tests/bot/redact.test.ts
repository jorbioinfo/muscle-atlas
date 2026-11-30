import { describe, expect, it } from 'vitest';
import { redact } from '../../bot/redact.ts';

// Built at runtime from parts: no token-shaped literal is committed.
const token = '123456' + ':' + 'A'.repeat(20);
const botToken = 'bot' + token;
const apiKey = 'TEST_API_KEY_NOT_REAL_' + 'x'.repeat(8);

describe('redact', () => {
  it('hides a token inside a URL', () => {
    const out = redact(`fetch failed: https://api.telegram.org/${botToken}/getFile?file_id=1`, []);
    expect(out).not.toContain(token);
    expect(out).toContain('[已隱藏]');
    expect(out).toContain('https://api.telegram.org/');
    expect(out).toContain('/getFile?file_id=1');
  });
  it('hides a token inside a file URL', () => {
    const out = redact(`https://api.telegram.org/file/${botToken}/videos/a.mp4`, []);
    expect(out).not.toContain(token);
  });
  it('hides a bare API key given as a secret', () => {
    const out = redact(`401 invalid x-api-key ${apiKey} rejected`, [apiKey]);
    expect(out).toBe('401 invalid x-api-key [已隱藏] rejected');
  });
  it('hides a configured token even without the bot prefix', () => {
    expect(redact(`token=${token}`, [token])).toBe('token=[已隱藏]');
  });
  it('hides a URL-encoded secret', () => {
    expect(redact(`q=${encodeURIComponent(token)}`, [token])).not.toContain('AAAAAAAAAAAAAAAAAAAA');
  });
  it('hides every occurrence', () => {
    expect(redact(`${apiKey} ${apiKey}`, [apiKey])).toBe('[已隱藏] [已隱藏]');
  });
  it('ignores empty secrets and leaves plain text alone', () => {
    expect(redact('hello world', ['', 'zzz'])).toBe('hello world');
  });
});

describe('redact safety-net patterns (fix round 1)', () => {
  it('hides an Anthropic-shaped key with no secrets given', () => {
    const key = 'sk-' + 'ant-' + 'x'.repeat(20);
    const out = redact(`bad key ${key} end`, []);
    expect(out).toBe('bad key [已隱藏] end');
  });
  it('hides a bare token shape with no secrets given', () => {
    const bare = '1234567' + ':' + 'B'.repeat(35);
    const out = redact(`token ${bare} end`, []);
    expect(out).toBe('token [已隱藏] end');
  });
});
