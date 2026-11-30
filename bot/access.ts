import type { BotConfig } from './types.ts';

/**
 * True only for the owner in a one-to-one chat: a paired `allowedUserId`, a sender id equal to it,
 * and a private chat. Everything else (strangers, groups, channels, messages without a sender,
 * pairing mode) is false, so the caller neither replies, downloads nor calls Claude.
 */
export function isAllowed(msg: { from?: { id: number }; chat: { type: string } }, cfg: BotConfig): boolean {
  const allowed = cfg.allowedUserId;
  if (allowed === null || !Number.isSafeInteger(allowed)) return false;
  const id = msg.from?.id;
  return typeof id === 'number' && id === allowed && msg.chat?.type === 'private';
}
