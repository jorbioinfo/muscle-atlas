const MIN_FRAMES = 8;
const SPARSE_AFTER_SEC = 180;

/**
 * Frame timestamps (seconds) spread evenly over the clip: `(i + 0.5) * duration / n` with
 * `n = clamp(ceil(duration), 8, maxFrames)` — about one per second, never more than `maxFrames`.
 */
export function planFrames(durationSec: number, maxFrames: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('影片長度讀不出來');
  if (!Number.isSafeInteger(maxFrames) || maxFrames < 1) throw new Error('取樣張數設定不正確');
  const n = Math.min(maxFrames, Math.max(MIN_FRAMES, Math.ceil(durationSec)));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * durationSec) / n);
}

/** True when the clip is longer than three minutes, so the frames are far apart. */
export function isSparse(durationSec: number, _maxFrames: number): boolean {
  return durationSec > SPARSE_AFTER_SEC;
}
