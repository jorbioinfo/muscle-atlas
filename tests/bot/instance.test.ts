import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCK_NAME, acquireLock, sweepWorkDirs } from '../../bot/instance.ts';
import { StartupError } from '../../bot/startup.ts';

// Everything here runs in a fresh temp dir: never the real ~/.muscle-atlas-bot or the real temp dir.
let base: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'instance-test-'));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const BOOT = 1_700_000_000_000;
const lockOpts = (dir: string, over: object = {}) => ({ dir, pid: 4321, bootTimeMs: BOOT, isAlive: () => false, ...over });
const errorOf = (fn: () => unknown): Error => {
  try {
    fn();
  } catch (e) {
    return e as Error;
  }
  throw new Error('expected a throw');
};

describe('acquireLock (M4)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = join(base, 'bot');
    await mkdir(dir, { mode: 0o700 });
  });

  it('acquires: an exclusive 600 lock file with the pid and start time; release removes it', async () => {
    const lock = acquireLock(lockOpts(dir));
    const path = join(dir, LOCK_NAME);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const data = JSON.parse(await readFile(path, 'utf8'));
    expect(data.pid).toBe(4321);
    expect(typeof data.startedAt).toBe('string');
    expect(Number.isNaN(Date.parse(data.startedAt))).toBe(false);
    lock.release();
    expect(existsSync(path)).toBe(false);
    lock.release(); // twice is harmless
  });

  it('refuses while another live instance holds it: a Chinese StartupError, the lock left as it was', async () => {
    acquireLock(lockOpts(dir, { pid: 1111 }));
    const before = await readFile(join(dir, LOCK_NAME), 'utf8');
    const e = errorOf(() => acquireLock(lockOpts(dir, { pid: 2222, isAlive: (p: number) => p === 1111 })));
    expect(e).toBeInstanceOf(StartupError);
    expect(e.message).toContain('已經有另一個機器人在執行');
    expect(e.message).toContain('1111');
    expect(await readFile(join(dir, LOCK_NAME), 'utf8')).toBe(before);
  });

  it('takes over a stale lock whose pid is not alive', async () => {
    acquireLock(lockOpts(dir, { pid: 1111 }));
    const lock = acquireLock(lockOpts(dir, { pid: 2222, isAlive: () => false }));
    expect(JSON.parse(await readFile(join(dir, LOCK_NAME), 'utf8')).pid).toBe(2222);
    lock.release();
    expect(existsSync(join(dir, LOCK_NAME))).toBe(false);
  });

  it('takes over a lock from before a reboot even if its pid is in use again', async () => {
    acquireLock(lockOpts(dir, { pid: 1111 }));
    const lock = acquireLock(lockOpts(dir, { pid: 2222, isAlive: () => true, bootTimeMs: BOOT + 3_600_000 }));
    expect(JSON.parse(await readFile(join(dir, LOCK_NAME), 'utf8')).pid).toBe(2222);
    lock.release();
  });

  it('an unreadable lock: refused while fresh (another instance may be starting), taken over once old', async () => {
    const path = join(dir, LOCK_NAME);
    await writeFile(path, 'not json', { mode: 0o600 });
    expect(() => acquireLock(lockOpts(dir))).toThrow(StartupError);
    const old = new Date(Date.now() - 60_000);
    await utimes(path, old, old);
    acquireLock(lockOpts(dir)).release();
  });

  it('never follows or deletes a lock path that is a symlink', async () => {
    const target = join(base, 'target.txt');
    await writeFile(target, 'keep me');
    await symlink(target, join(dir, LOCK_NAME));
    expect(() => acquireLock(lockOpts(dir))).toThrow(StartupError);
    expect(await readFile(target, 'utf8')).toBe('keep me');
    expect((await readdir(dir))).toEqual([LOCK_NAME]);
  });

  it('never deletes a lock path that is a directory', async () => {
    await mkdir(join(dir, LOCK_NAME));
    expect(() => acquireLock(lockOpts(dir))).toThrow(StartupError);
    expect((await stat(join(dir, LOCK_NAME))).isDirectory()).toBe(true);
  });

  it('release leaves a lock that is no longer ours alone', async () => {
    const lock = acquireLock(lockOpts(dir, { pid: 1111 }));
    await rm(join(dir, LOCK_NAME));
    const other = acquireLock(lockOpts(dir, { pid: 2222 }));
    lock.release();
    expect(JSON.parse(await readFile(join(dir, LOCK_NAME), 'utf8')).pid).toBe(2222);
    other.release();
  });
});

describe('sweepWorkDirs (M3)', () => {
  let tmp: string;
  let outside: string;
  beforeEach(async () => {
    tmp = join(base, 'T');
    outside = join(base, 'outside');
    await mkdir(tmp);
    await mkdir(outside);
    await writeFile(join(outside, 'precious.mov'), 'x');
  });

  const left = async () => (await readdir(tmp)).sort();

  it('removes only leftover bot work dirs: right prefix and shape, directly in the temp dir, ours, not a symlink', async () => {
    for (const d of ['muscle-atlas-bot-AbC123', 'muscle-atlas-bot-xyz789']) {
      await mkdir(join(tmp, d));
      await writeFile(join(tmp, d, 'video'), 'video bytes');
      await writeFile(join(tmp, d, 'frame-0.jpg'), 'jpeg');
    }
    await mkdir(join(tmp, 'muscle-atlas-bot-AbC123', 'nested'));
    await symlink(outside, join(tmp, 'muscle-atlas-bot-AbC123', 'nested', 'link')); // inside a swept dir
    const keep = [
      'muscle-atlas-bot-Ab12', // wrong shape
      'muscle-atlas-bot-AbC123x',
      'muscle-atlas-bot-',
      'other-AbC123',
      'MUSCLE-ATLAS-BOT-Qwe123', // case differs (and no clash on a case-insensitive disk)
    ];
    for (const d of keep) await mkdir(join(tmp, d));
    await writeFile(join(tmp, 'muscle-atlas-bot-file01'), 'a file, not a dir');
    await symlink(outside, join(tmp, 'muscle-atlas-bot-link01'));
    await mkdir(join(tmp, 'sub'));
    await mkdir(join(tmp, 'sub', 'muscle-atlas-bot-NeSt01')); // not directly in the temp dir

    const res = await sweepWorkDirs({ tmp });

    expect(res).toEqual({ removed: 2, failed: 0 });
    expect(await left()).toEqual([...keep, 'muscle-atlas-bot-file01', 'muscle-atlas-bot-link01', 'sub'].sort());
    expect(existsSync(join(tmp, 'sub', 'muscle-atlas-bot-NeSt01'))).toBe(true);
    expect(await readFile(join(outside, 'precious.mov'), 'utf8')).toBe('x');
    expect(await readFile(join(tmp, 'muscle-atlas-bot-link01', 'precious.mov'), 'utf8')).toBe('x');
  });

  it('removes nothing owned by another user', async () => {
    await mkdir(join(tmp, 'muscle-atlas-bot-AbC123'));
    const res = await sweepWorkDirs({ tmp, uid: (process.getuid?.() ?? 0) + 1 });
    expect(res).toEqual({ removed: 0, failed: 0 });
    expect(await left()).toEqual(['muscle-atlas-bot-AbC123']);
  });

  it('defaults to os.tmpdir() (here a temp TMPDIR)', async () => {
    await mkdir(join(tmp, 'muscle-atlas-bot-AbC123'));
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = tmp;
    try {
      expect(tmpdir()).toBe(tmp);
      expect(await sweepWorkDirs()).toEqual({ removed: 1, failed: 0 });
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
    expect(await left()).toEqual([]);
  });

  it('an empty or missing temp dir is fine', async () => {
    expect(await sweepWorkDirs({ tmp })).toEqual({ removed: 0, failed: 0 });
    await expect(sweepWorkDirs({ tmp: join(base, 'missing') })).rejects.toThrow();
  });
});
