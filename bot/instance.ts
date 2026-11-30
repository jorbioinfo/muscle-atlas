/**
 * Startup housekeeping for `npm run bot` (not `--check`): one bot at a time (a lock file in the
 * bot's folder), and removing work dirs a hard exit left behind (they can hold a video).
 * Neither ever follows a symlink, and neither deletes anything that fails one of its checks.
 */
import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, unlinkSync, writeSync } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { tmpdir, uptime } from 'node:os';
import { join } from 'node:path';
import { CONFIG_DIR } from './config.ts';
import { StartupError } from './startup.ts';
import { WORK_PREFIX, ensurePrivateDir } from './store.ts';

export const LOCK_NAME = 'bot.lock';
const MAX_LOCK_BYTES = 4096;
/** A lock written in another boot is stale whatever its pid: pids are reused after a restart. */
const BOOT_TOLERANCE_MS = 5 * 60 * 1000;
/** An unreadable lock this young may be another instance between creating and writing it. */
const FRESH_MS = 10 * 1000;

export interface LockOptions {
  /** Default `~/.muscle-atlas-bot`; tests pass a temp dir. */
  dir?: string;
  pid?: number;
  /** Whether a process with this pid is running; default `process.kill(pid, 0)`. */
  isAlive?: (pid: number) => boolean;
  /** When this machine booted (ms since epoch); default from `os.uptime()`. */
  bootTimeMs?: number;
  now?: () => Date;
}

export interface InstanceLock {
  /** Removes the lock file if it is still ours. Safe to call more than once; never throws. */
  release(): void;
}

interface LockData {
  pid: number;
  startedAt: string;
  boot: number;
  nonce: string;
}

const defaultIsAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0); // signal 0: an existence check, nothing is sent
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'; // exists, owned by someone else
  }
};

const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;

/** The lock file's text, read without following a symlink; null if it is not a small regular file of ours. */
function readLock(path: string, uid: number | null): { text: string; mtimeMs: number } | null {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || (uid !== null && st.uid !== uid) || st.size > MAX_LOCK_BYTES) return null;
    const buf = Buffer.alloc(MAX_LOCK_BYTES);
    const n = readSync(fd, buf, 0, MAX_LOCK_BYTES, 0);
    return { text: buf.subarray(0, n).toString('utf8'), mtimeMs: st.mtimeMs };
  } finally {
    closeSync(fd);
  }
}

function parseLock(text: string): LockData | null {
  try {
    const d = JSON.parse(text) as Partial<LockData> | null;
    if (typeof d !== 'object' || d === null) return null;
    if (!Number.isSafeInteger(d.pid) || (d.pid as number) <= 0) return null;
    if (typeof d.boot !== 'number' || !Number.isFinite(d.boot)) return null;
    if (typeof d.nonce !== 'string' || typeof d.startedAt !== 'string') return null;
    return d as LockData;
  } catch {
    return null;
  }
}

/** Creates the lock file exclusively (fails if anything, even a symlink, is at the path), 600. */
function createLock(path: string, data: LockData): boolean {
  let fd: number;
  try {
    fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  } catch (err) {
    if (errCode(err) === 'EEXIST') return false;
    throw err;
  }
  try {
    writeSync(fd, JSON.stringify(data) + '\n');
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return true;
}

const heldMessage = (pid: number | null) =>
  `已經有另一個機器人在執行${pid !== null ? `（程式編號 ${pid}）` : ''}。同時只能有一個機器人在收訊息，否則同一段影片可能被分析兩次、每天的次數上限也會失準。\n` +
  '請先停掉另一個：在終端機執行的，到那個視窗按 Ctrl+C；背景執行的，執行 launchctl bootout "gui/$(id -u)/com.muscle-atlas.bot"。之後再啟動這一個。';

/**
 * Takes the single-instance lock `<dir>/bot.lock` (pid, start time), or throws a `StartupError`
 * in Chinese. An existing lock is taken over only when it is stale: a regular file of ours whose
 * pid is not running, or one written before the last reboot, or an unreadable one older than 10 s.
 * Anything else at the path (a symlink, a folder, another user's file) is refused and left alone.
 */
export function acquireLock(opts: LockOptions = {}): InstanceLock {
  const dir = opts.dir ?? CONFIG_DIR;
  const pid = opts.pid ?? process.pid;
  const isAlive = opts.isAlive ?? defaultIsAlive;
  const boot = opts.bootTimeMs ?? Date.now() - uptime() * 1000;
  const now = opts.now ?? (() => new Date());
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const path = join(dir, LOCK_NAME);
  const data: LockData = { pid, startedAt: now().toISOString(), boot, nonce: randomBytes(12).toString('hex') };

  ensurePrivateDir(dir);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (createLock(path, data)) {
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          try {
            const cur = readLock(path, uid);
            if (cur && parseLock(cur.text)?.nonce === data.nonce) unlinkSync(path);
          } catch {
            // best effort: a lock left behind is stale (dead pid) and is taken over next time
          }
        },
      };
    }

    // Something is at the path. Decide whether it is a stale lock of ours, without following links.
    let st;
    try {
      st = lstatSync(path);
    } catch (err) {
      if (errCode(err) === 'ENOENT') continue; // it went away meanwhile: try again
      throw err;
    }
    if (!st.isFile() || st.isSymbolicLink() || (uid !== null && st.uid !== uid)) {
      throw new StartupError(`${path} 不是機器人的鎖定檔（不是你的一般檔案）。請確認沒有其他機器人在執行後，自己把它刪掉再啟動。`);
    }
    const cur = readLock(path, uid);
    if (cur === null) throw new StartupError(`讀不到 ${path}。請確認沒有其他機器人在執行後，自己把它刪掉再啟動。`);
    const held = parseLock(cur.text);
    if (held === null) {
      if (now().getTime() - cur.mtimeMs < FRESH_MS) throw new StartupError(heldMessage(null));
    } else {
      const sameBoot = Math.abs(held.boot - boot) <= BOOT_TOLERANCE_MS;
      if (sameBoot && held.pid !== pid && isAlive(held.pid)) throw new StartupError(heldMessage(held.pid));
    }
    try {
      unlinkSync(path); // stale: a regular file of ours, checked just above
    } catch (err) {
      if (errCode(err) !== 'ENOENT') throw err;
    }
  }
  throw new StartupError(heldMessage(null));
}

const WORK_DIR_NAME = new RegExp(`^${WORK_PREFIX}[A-Za-z0-9]{6}$`);

export interface SweepOptions {
  /** Default `os.tmpdir()`; tests pass a temp dir. */
  tmp?: string;
  /** Default the current user's uid. */
  uid?: number;
}

/**
 * Removes work dirs a hard exit (crash, SIGKILL, power loss) left behind, so no video survives.
 * Only entries directly in the temp dir that match every condition: named like this bot's
 * `mkdtemp` dirs, a real directory (not a symlink), owned by the current user. Call it while
 * holding the lock, before any work dir of this run exists.
 */
export async function sweepWorkDirs(opts: SweepOptions = {}): Promise<{ removed: number; failed: number }> {
  const tmp = opts.tmp ?? tmpdir();
  const uid = opts.uid ?? (typeof process.getuid === 'function' ? process.getuid() : null);
  if (uid === null) return { removed: 0, failed: 0 }; // cannot tell whose: touch nothing
  let removed = 0;
  let failed = 0;
  for (const name of await readdir(tmp)) {
    if (!WORK_DIR_NAME.test(name)) continue;
    const path = join(tmp, name);
    try {
      const st = await lstat(path);
      if (st.isSymbolicLink() || !st.isDirectory() || st.uid !== uid) continue;
      await rm(path, { recursive: true }); // removes links inside, never what they point to
      removed++;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}
