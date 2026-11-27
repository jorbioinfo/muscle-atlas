import type { Side } from './types.ts';

/** Every side an entry can have, in display order (left, right, midline). */
export const SIDES: readonly Side[] = ['L', 'R', 'M'];

/** State / highlight key of one side of one entry: '<muscleId>:<Side>'. */
export function makeKey(muscleId: string, side: Side): string {
  return `${muscleId}:${side}`;
}

/**
 * Splits '<muscleId>' or '<muscleId>:<suffix>' at its last colon. `side` is null without a colon;
 * it is the raw suffix otherwise (check it with `isSide`), so a malformed key is never silently
 * read as a different side.
 */
export function parseKey(key: string): { id: string; side: string | null } {
  const i = key.lastIndexOf(':');
  return i === -1 ? { id: key, side: null } : { id: key.slice(0, i), side: key.slice(i + 1) };
}

export function isSide(s: string | null): s is Side {
  return s !== null && (SIDES as readonly string[]).includes(s);
}
