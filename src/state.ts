import type { VisualState } from './scene/apply.ts';

export type { VisualState };

/**
 * The single source of truth for what the scene shows. UI modules import this file (never
 * main.ts) to read or change state; the scene subscribes and re-applies on every change.
 */
const state: VisualState = { slider: 0, hovered: null, selected: [], solo: false, heat: null };
const listeners = new Set<(s: VisualState) => void>();

export function getState(): VisualState {
  return state;
}

export function setState(patch: Partial<VisualState>): void {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

/** Calls `fn` after every setState; returns the unsubscribe function. */
export function subscribe(fn: (s: VisualState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
