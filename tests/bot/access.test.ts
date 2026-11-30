import { describe, expect, it } from 'vitest';
import { isAllowed } from '../../bot/access.ts';
import { parseConfig } from '../../bot/config.ts';

const base = { telegramToken: '1' + ':' + 'TEST_TOKEN_NOT_REAL', anthropicApiKey: 'TEST_API_KEY_NOT_REAL' };
const cfg = parseConfig({ ...base, allowedUserId: 1001 });
const pairing = parseConfig(base);

describe('isAllowed', () => {
  it('serves the owner in a private chat', () => {
    expect(isAllowed({ from: { id: 1001 }, chat: { type: 'private' } }, cfg)).toBe(true);
  });
  it('refuses a stranger', () => {
    expect(isAllowed({ from: { id: 2002 }, chat: { type: 'private' } }, cfg)).toBe(false);
  });
  it('refuses the owner in a group chat', () => {
    expect(isAllowed({ from: { id: 1001 }, chat: { type: 'group' } }, cfg)).toBe(false);
    expect(isAllowed({ from: { id: 1001 }, chat: { type: 'supergroup' } }, cfg)).toBe(false);
    expect(isAllowed({ from: { id: 1001 }, chat: { type: 'channel' } }, cfg)).toBe(false);
  });
  it('refuses everyone in pairing mode', () => {
    expect(isAllowed({ from: { id: 1001 }, chat: { type: 'private' } }, pairing)).toBe(false);
    expect(isAllowed({ from: { id: 0 }, chat: { type: 'private' } }, pairing)).toBe(false);
  });
  it('refuses a message without a sender', () => {
    expect(isAllowed({ chat: { type: 'private' } }, cfg)).toBe(false);
  });
  it('refuses a sender id that is not a number', () => {
    const msg = { from: { id: '1001' }, chat: { type: 'private' } } as unknown as Parameters<typeof isAllowed>[0];
    expect(isAllowed(msg, cfg)).toBe(false);
  });
});
