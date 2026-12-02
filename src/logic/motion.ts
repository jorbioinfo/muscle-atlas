import { clamp01 } from './clamp.ts';

export const FAST_MS = 120;
export const MOVE_MS = 220;
export const IGNITE_MS = 260;
export const REVEAL_MS = 420;

export const easeOut = (t: number) => t * (2 - t);
export const easeInOut = (t: number) => t * t * (3 - 2 * t);

export function progress(now: number, start: number, duration: number): number {
  return duration === 0 || now >= start + duration ? 1 : clamp01((now - start) / duration);
}

/** Angular arc, target travel and zoom each contribute to the time the eye needs to follow. */
export function cameraDuration(pan: number, zoom: number, angle: number, radius: number): number {
  const travel = pan + zoom + Math.abs(angle) * Math.min(radius, 1);
  return travel < 1e-6 ? 0 : Math.min(820, MOVE_MS + Math.round(220 * Math.sqrt(travel)));
}

/** Rows are already sorted strongest first. Equal intensities, including merged sides, light together. */
export function heatSchedule(rows: readonly { intensity: number; keys: readonly string[] }[], span = 440): Map<string, number> {
  const groups = new Set(rows.map((row) => row.intensity)).size;
  const step = Math.min(38, span / Math.max(1, groups - 1));
  const schedule = new Map<string, number>();
  let rank = -1;
  let previous = -Infinity;
  for (const row of rows) {
    if (row.intensity !== previous) rank++;
    previous = row.intensity;
    for (const key of row.keys) schedule.set(key, rank * step);
  }
  return schedule;
}

/** One clocked ignition, including its strongest-first delay. Very short cues compress the beat. */
export function ignitionProgress(elapsedMs: number, cueMs: number, delayMs: number): number {
  const scale = Math.min(1, cueMs / (IGNITE_MS + FAST_MS));
  return progress(elapsedMs, delayMs * scale, IGNITE_MS * scale);
}

export function ignitionPulse(at: number): number {
  const peak = 0.28;
  return easeOut(clamp01(at / peak)) * (1 - easeInOut(clamp01((at - peak) / (1 - peak))));
}

export class TweenValues {
  readonly value: Float64Array;
  private readonly from: Float64Array;
  private readonly target: Float64Array;
  private start = 0;
  private duration = 0;
  private curve = easeOut;
  active = false;

  constructor(initial: Float64Array) {
    this.value = initial.slice();
    this.from = initial.slice();
    this.target = initial.slice();
  }

  retarget(next: Float64Array, start: number, duration: number, curve = easeOut): boolean {
    if (!next.some((v, i) => v !== this.target[i])) {
      if (duration !== 0 || !this.active) return false;
      this.finish();
      return true;
    }
    this.from.set(this.value);
    this.target.set(next);
    this.start = start;
    this.duration = duration;
    this.curve = curve;
    this.active = duration > 0 && next.some((v, i) => v !== this.value[i]);
    if (!this.active) this.finish();
    return true;
  }

  advance(now: number): boolean {
    if (!this.active || now < this.start) return this.active;
    const t = progress(now, this.start, this.duration);
    if (t === 1) {
      this.finish();
    } else {
      const e = this.curve(t);
      for (let i = 0; i < this.value.length; i++) {
        this.value[i] = this.from[i]! + (this.target[i]! - this.from[i]!) * e;
      }
    }
    return this.active;
  }

  finish(): void {
    this.value.set(this.target);
    this.active = false;
  }

  /** Adopt a value sampled from a playhead as the starting point for future retargets. */
  snap(next: Float64Array): void {
    this.target.set(next);
    this.finish();
  }
}
