export const FADE_WIDTH = 0.25;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** depth 與 slider 皆為 0–1；slider=0 全部顯示，slider=1 只剩最深層 */
export function layerOpacity(depth: number, slider: number): number {
  return clamp01(1 - (clamp01(slider) - clamp01(depth)) / FADE_WIDTH);
}

export function isPickable(opacity: number): boolean {
  return opacity > 0.5;
}
