export const FADE_WIDTH = 0.25;

/** One clamp for the module: NaN and ±Infinity count as 0. */
export const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * depth 與 slider 皆為 0–1；slider=0 全部顯示。depth 1（各區最深層與 floor 肌肉）永不淡出。
 * 每層從 slider = depth 開始以 FADE_WIDTH 淡出；離終點不到 FADE_WIDTH 的層改在剩下的行程內淡完，
 * 所以 slider=1 時畫面上只剩 depth 1 的肌肉，不留半透明的外層。
 */
export function layerOpacity(depth: number, slider: number): number {
  const d = clamp01(depth);
  if (d >= 1) return 1;
  const width = Math.min(FADE_WIDTH, 1 - d);
  return clamp01(1 - (clamp01(slider) - d) / width);
}

export function isPickable(opacity: number): boolean {
  return opacity > 0.5;
}
