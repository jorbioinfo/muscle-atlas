import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export interface FrameExtractor {
  probe(videoPath: string): Promise<{ durationSec: number }>;
  extract(videoPath: string, timestamps: number[], longSide: number, outDir: string): Promise<{ path: string; t: number }[]>;
}

export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

const TIMEOUT_MS = 30_000;
const MAX_STDOUT = 64 * 1024;
const MAX_STDERR = 8 * 1024;
const MAX_FRAMES = 200;
/**
 * Inputs are local files only (`file:` prefix + `-protocol_whitelist file`), opened by ordinary
 * video demuxers only: playlist/concat/image-sequence formats, which can make ffmpeg read other
 * files or URLs named inside a crafted "video", are not on the list.
 */
const INPUT_GUARD = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi'];

/** `file:<absolute path>`: one argv element, never an option (`-…`) or another protocol (`http:`, `concat:`). */
function fileArg(path: string, what: string): string {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error(`${what}必須是絕對路徑`);
  return `file:${path}`;
}

/**
 * Pure: ffmpeg argv for one JPEG frame at `t` seconds. Seeks before the input, keeps ffmpeg's
 * default autorotation (so `iw`/`ih` are the displayed size), fits the frame inside a
 * `longSide`-square without ever upscaling, rounds both sides to even, JPEG quality 4, and never
 * overwrites an existing file.
 */
export function buildFfmpegArgs(videoPath: string, t: number, longSide: number, outPath: string): string[] {
  if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) throw new Error('取樣時間不正確');
  if (!Number.isSafeInteger(longSide) || longSide < 16 || longSide > 8192) throw new Error('畫面尺寸設定不正確');
  const scale =
    `scale=w='min(${longSide},iw)':h='min(${longSide},ih)'` + ':force_original_aspect_ratio=decrease:force_divisible_by=2';
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-n',
    '-ss',
    t.toFixed(3),
    ...INPUT_GUARD,
    '-i',
    fileArg(videoPath, '影片'),
    '-frames:v',
    '1',
    '-an',
    '-vf',
    scale,
    '-q:v',
    '4',
    fileArg(outPath, '輸出檔'),
  ];
}

/** Pure: ffprobe argv that prints the container duration as JSON. */
export function buildFfprobeArgs(videoPath: string): string[] {
  return ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', ...INPUT_GUARD, fileArg(videoPath, '影片')];
}

/** The last line of a tool's error output, one short line without control characters. */
function lastLine(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((l) => l.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim()).filter(Boolean);
  const last = lines[lines.length - 1] ?? '';
  return Array.from(last).slice(0, 200).join('');
}

function run(spawn: SpawnFn, command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch {
      reject(new Error(`${command} 無法啟動`));
      return;
    }
    let out = '';
    let err = '';
    let timedOut = false;
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (c: string) => {
      if (out.length < MAX_STDOUT) out += c;
    });
    child.stderr?.on('data', (c: string) => {
      err = (err + c).slice(-MAX_STDERR);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.once('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new Error(`${command} 無法執行${e.code === 'ENOENT' ? '（找不到程式）' : ''}`));
    });
    child.once('close', (code: number | null) => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`${command} 逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）`));
      else if (code !== 0) {
        const why = lastLine(err);
        reject(new Error(`${command} 失敗（代碼 ${code ?? '?'}）${why ? `：${why}` : ''}`));
      } else resolve(out);
    });
  });
}

export interface FrameExtractorOptions {
  ffmpeg?: string;
  ffprobe?: string;
  spawn?: SpawnFn;
  timeoutMs?: number;
}

/**
 * ffmpeg/ffprobe adapter. Every process gets an argv array (no shell) and a timeout (default
 * 30 s, then SIGKILL), and calls on one extractor run strictly one at a time.
 */
export function createFrameExtractor(opts: FrameExtractorOptions = {}): FrameExtractor {
  const spawn = opts.spawn ?? (nodeSpawn as SpawnFn);
  const ffmpeg = opts.ffmpeg ?? 'ffmpeg';
  const ffprobe = opts.ffprobe ?? 'ffprobe';
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;

  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job, job);
    queue = next.catch(() => {});
    return next;
  };

  return {
    probe: (videoPath) =>
      serial(async () => {
        const out = await run(spawn, ffprobe, buildFfprobeArgs(videoPath), timeoutMs);
        let duration = Number.NaN;
        try {
          const d = (JSON.parse(out) as { format?: { duration?: unknown } }).format?.duration;
          duration = typeof d === 'string' || typeof d === 'number' ? Number(d) : Number.NaN;
        } catch {
          // falls through to the error below
        }
        if (!Number.isFinite(duration) || duration <= 0) throw new Error('影片長度讀不出來');
        return { durationSec: duration };
      }),

    extract: (videoPath, timestamps, longSide, outDir) =>
      serial(async () => {
        if (!isAbsolute(outDir)) throw new Error('畫面資料夾必須是絕對路徑');
        if (!Array.isArray(timestamps) || timestamps.length === 0 || timestamps.length > MAX_FRAMES) {
          throw new Error('取樣張數不正確');
        }
        const frames: { path: string; t: number }[] = [];
        for (const [i, t] of timestamps.entries()) {
          const path = join(outDir, `frame-${String(i).padStart(3, '0')}.jpg`);
          await run(spawn, ffmpeg, buildFfmpegArgs(videoPath, t, longSide, path), timeoutMs);
          // Seeking past the last frame exits 0 without writing anything: skip that timestamp.
          const made = await stat(path).then((s) => s.isFile() && s.size > 0, () => false);
          if (made) frames.push({ path, t });
        }
        if (frames.length === 0) throw new Error('影片裡取不出任何畫面');
        return frames;
      }),
  };
}
