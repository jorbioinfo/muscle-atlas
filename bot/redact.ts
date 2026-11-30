const HIDDEN = '[已隱藏]';

/** Telegram bot tokens as they appear in Bot API URLs (`bot<id>:<secret>`, also with `:` encoded). */
const BOT_TOKEN_IN_URL = /bot\d+(?::|%3A)[\w-]+/gi;
/** A bare token-shaped string (`<id>:<35 chars>`), e.g. a token pasted without the `bot` prefix. */
const BARE_TOKEN = /\b\d{5,}:[\w-]{30,}/g;
/** Anthropic API keys. */
const ANTHROPIC_KEY = /sk-ant-[\w-]{10,}/g;

/**
 * Text safe for a log line or an error reply: every given secret (as is and URL-encoded) and
 * every token- or key-shaped string replaced by `[已隱藏]`.
 */
export function redact(text: string, secrets: string[]): string {
  const forms = new Set<string>();
  for (const s of secrets) {
    if (typeof s !== 'string' || s === '') continue;
    forms.add(s);
    forms.add(encodeURIComponent(s));
  }
  let out = text;
  // Longest first, so a secret that contains another is hidden whole.
  for (const f of [...forms].sort((a, b) => b.length - a.length)) out = out.split(f).join(HIDDEN);
  return out.replace(BOT_TOKEN_IN_URL, HIDDEN).replace(BARE_TOKEN, HIDDEN).replace(ANTHROPIC_KEY, HIDDEN);
}
