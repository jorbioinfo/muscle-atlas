/** Persisted between runs: Telegram update offset and today's analysis count. */
export interface BotState {
  offset: number;
  day: string; // local date YYYY-MM-DD
  count: number;
}

/** The local date `YYYY-MM-DD` (the day the daily limit counts in). */
export function localDay(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/**
 * Pure: takes one of today's analysis slots. The count restarts when `day !== today`. A corrupt
 * count or limit fails closed (refused), so a damaged state file can never lift the spending cap.
 */
export function takeSlot(state: BotState, today: string, limit: number): { ok: boolean; state: BotState } {
  const sameDay = state.day === today;
  const raw = sameDay ? state.count : 0;
  const used = Number.isSafeInteger(raw) && raw >= 0 ? raw : Number.POSITIVE_INFINITY;
  const next: BotState = { offset: state.offset, day: today, count: sameDay ? state.count : 0 };
  if (!Number.isSafeInteger(limit) || limit < 1 || used >= limit) return { ok: false, state: next };
  return { ok: true, state: { ...next, count: used + 1 } };
}
