/** Clamps to 0–1; NaN and ±Infinity count as 0 (the one clamp for slider, depth and intensity). */
export const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
