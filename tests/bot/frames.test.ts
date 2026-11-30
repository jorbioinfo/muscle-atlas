import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildFfmpegArgs, buildFfprobeArgs, createFrameExtractor, type SpawnFn } from '../../bot/frames.ts';

const VIDEO = '/tmp/work dir; rm -rf ~/x/video.mp4';
const OUT = '/tmp/work dir; rm -rf ~/x/frame-000.jpg';

describe('buildFfmpegArgs', () => {
  const args = buildFfmpegArgs(VIDEO, 12.25, 768, OUT);

  it('seeks to the timestamp before the input and takes exactly one frame', () => {
    const ss = args.indexOf('-ss');
    expect(ss).toBeGreaterThanOrEqual(0);
    expect(Number(args[ss + 1])).toBeCloseTo(12.25, 3);
    expect(ss).toBeLessThan(args.indexOf('-i'));
    expect(args.filter((a) => a === '-frames:v')).toHaveLength(1);
    expect(args[args.indexOf('-frames:v') + 1]).toBe('1');
  });

  it('scales the longer displayed side to longSide, both orientations, no upscaling, even sizes', () => {
    const vf = args[args.indexOf('-vf') + 1] ?? '';
    expect(vf).toContain("w='min(768,iw)'");
    expect(vf).toContain("h='min(768,ih)'");
    expect(vf).toContain('force_original_aspect_ratio=decrease');
    expect(vf).toContain('force_divisible_by=2');
    const other = buildFfmpegArgs(VIDEO, 0, 512, OUT);
    expect(other[other.indexOf('-vf') + 1]).toContain("w='min(512,iw)'");
  });

  it('uses JPEG quality 4 and keeps autorotation', () => {
    expect(args[args.indexOf('-q:v') + 1]).toBe('4');
    expect(args).not.toContain('-noautorotate');
  });

  it('passes each path as one argv element (spaces and ; stay inside), file-protocol only', () => {
    expect(args[args.indexOf('-i') + 1]).toBe(`file:${VIDEO}`);
    expect(args[args.length - 1]).toBe(`file:${OUT}`);
    expect(args.filter((a) => a.includes(VIDEO))).toHaveLength(1);
    expect(args[args.indexOf('-protocol_whitelist') + 1]).toBe('file');
    expect(args).toContain('-format_whitelist');
    expect(args).toContain('-nostdin');
    expect(args).toContain('-n'); // never overwrite
  });

  it('rejects relative paths and bad numbers', () => {
    expect(() => buildFfmpegArgs('video.mp4', 1, 768, OUT)).toThrow();
    expect(() => buildFfmpegArgs('-i', 1, 768, OUT)).toThrow();
    expect(() => buildFfmpegArgs(VIDEO, 1, 768, 'out.jpg')).toThrow();
    expect(() => buildFfmpegArgs(VIDEO, Number.NaN, 768, OUT)).toThrow();
    expect(() => buildFfmpegArgs(VIDEO, -1, 768, OUT)).toThrow();
    expect(() => buildFfmpegArgs(VIDEO, 1, 767.5, OUT)).toThrow();
    expect(() => buildFfmpegArgs(VIDEO, 1, 0, OUT)).toThrow();
  });
});

describe('buildFfprobeArgs', () => {
  it('asks for the format duration as JSON, file protocol only', () => {
    const args = buildFfprobeArgs(VIDEO);
    expect(args.join(' ')).toContain('-v error -show_entries format=duration -of json');
    expect(args[args.length - 1]).toBe(`file:${VIDEO}`);
    expect(args[args.indexOf('-protocol_whitelist') + 1]).toBe('file');
  });
});

/** A fake spawn: records argv, writes stdout, exits with a code (or never, for timeouts). */
function fakeSpawn(behave: (cmd: string, args: readonly string[]) => { stdout?: string; code?: number; hang?: boolean; touch?: string }) {
  const calls: { cmd: string; args: string[]; shell: unknown }[] = [];
  let running = 0;
  let maxRunning = 0;
  const fn: SpawnFn = (cmd, args, opts) => {
    calls.push({ cmd, args: [...args], shell: (opts as { shell?: unknown }).shell });
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    const child = new EventEmitter() as EventEmitter & {
      stdout: PassThrough;
      stderr: PassThrough;
      kill: (sig?: string) => boolean;
    };
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    const b = behave(cmd, args);
    const finish = (code: number | null, signal: string | null) => {
      running -= 1;
      child.emit('close', code, signal);
    };
    child.kill = () => {
      setImmediate(() => finish(null, 'SIGKILL'));
      return true;
    };
    if (!b.hang) {
      setImmediate(async () => {
        if (b.touch) await writeFile(b.touch, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
        if (b.stdout) child.stdout.write(b.stdout);
        child.stdout.end();
        child.stderr.end();
        finish(b.code ?? 0, null);
      });
    }
    return child as unknown as ReturnType<SpawnFn>;
  };
  return { fn, calls, maxRunning: () => maxRunning };
}

describe('createFrameExtractor', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'frames-test-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('probe reads the duration from ffprobe JSON, spawning without a shell', async () => {
    const s = fakeSpawn(() => ({ stdout: JSON.stringify({ format: { duration: '12.480000' } }) }));
    const fx = createFrameExtractor({ spawn: s.fn });
    await expect(fx.probe(join(dir, 'v.mp4'))).resolves.toEqual({ durationSec: 12.48 });
    expect(s.calls[0]?.cmd).toBe('ffprobe');
    expect(s.calls[0]?.shell).toBe(false);
  });

  it('probe rejects a missing or non-positive duration', async () => {
    for (const out of ['{}', '{"format":{"duration":"N/A"}}', '{"format":{"duration":"0"}}', 'not json']) {
      const s = fakeSpawn(() => ({ stdout: out }));
      await expect(createFrameExtractor({ spawn: s.fn }).probe(join(dir, 'v.mp4'))).rejects.toThrow();
    }
  });

  it('a non-zero exit rejects', async () => {
    const s = fakeSpawn(() => ({ code: 1 }));
    await expect(createFrameExtractor({ spawn: s.fn }).probe(join(dir, 'v.mp4'))).rejects.toThrow(/ffprobe/);
  });

  it('a process that hangs is killed after the timeout', async () => {
    const s = fakeSpawn(() => ({ hang: true }));
    const fx = createFrameExtractor({ spawn: s.fn, timeoutMs: 20 });
    await expect(fx.probe(join(dir, 'v.mp4'))).rejects.toThrow(/逾時/);
  });

  it('extract runs one ffmpeg per timestamp, one at a time, and returns the frames in order', async () => {
    const s = fakeSpawn((_cmd, args) => ({ touch: (args[args.length - 1] ?? '').replace(/^file:/, '') }));
    const fx = createFrameExtractor({ spawn: s.fn });
    const frames = await fx.extract(join(dir, 'v.mp4'), [0.5, 1.5, 2.5], 768, dir);
    expect(frames.map((f) => f.t)).toEqual([0.5, 1.5, 2.5]);
    expect(frames.map((f) => f.path)).toEqual([0, 1, 2].map((i) => join(dir, `frame-00${i}.jpg`)));
    expect(s.calls.every((c) => c.cmd === 'ffmpeg' && c.shell === false)).toBe(true);
    expect(s.maxRunning()).toBe(1);
  });

  it('extract skips timestamps that produced no frame, and fails when none did', async () => {
    let n = 0;
    const s = fakeSpawn((_cmd, args) => (n++ === 1 ? {} : { touch: (args[args.length - 1] ?? '').replace(/^file:/, '') }));
    const frames = await createFrameExtractor({ spawn: s.fn }).extract(join(dir, 'v.mp4'), [1, 2, 3], 768, dir);
    expect(frames.map((f) => f.t)).toEqual([1, 3]);

    const empty = await mkdtemp(join(dir, 'none-'));
    const none = fakeSpawn(() => ({}));
    await expect(createFrameExtractor({ spawn: none.fn }).extract(join(dir, 'v.mp4'), [1, 2], 768, empty)).rejects.toThrow();
  });

  it('concurrent calls are serialised (never two processes at once)', async () => {
    const s = fakeSpawn((_cmd, args) =>
      args.includes('-show_entries')
        ? { stdout: '{"format":{"duration":"3"}}' }
        : { touch: (args[args.length - 1] ?? '').replace(/^file:/, '') },
    );
    const fx = createFrameExtractor({ spawn: s.fn });
    await Promise.all([fx.probe(join(dir, 'v.mp4')), fx.extract(join(dir, 'v.mp4'), [1, 2], 768, dir)]);
    expect(s.maxRunning()).toBe(1);
  });
});
