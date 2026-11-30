import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { mkdtemp, open, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { CONFIG_DIR } from './config.ts';
import type { BotState } from './limits.ts';
import { localDay } from './limits.ts';
import { redact } from './redact.ts';

export interface Store {
  loadState(): Promise<BotState>;
  saveState(s: BotState): Promise<void>;
  /** One JSON file per analysis, no media. Returns the entry's id, for `updateHistory`. */
  appendHistory(entry: object): Promise<string>;
  /** Replaces (atomically) an entry this store wrote; refuses any other id. */
  updateHistory(id: string, entry: object): Promise<void>;
  makeWorkDir(): Promise<string>;
  removeWorkDir(dir: string): Promise<void>;
  /** Redacted, one line, to bot.log and stdout. */
  log(line: string): void;
}

export interface StoreOptions {
  /** Default `~/.muscle-atlas-bot`; tests pass a temp dir. */
  dir?: string;
  /** Values `log` hides: the Telegram token and the Anthropic key. */
  secrets: string[];
  stdout?: (line: string) => void;
  now?: () => Date;
  /** Deletes a work dir; injectable so a test of the refusal path can never delete anything. */
  remove?: (dir: string) => Promise<void>;
}

/** Work dirs are `mkdtemp(<os temp dir>/muscle-atlas-bot-)`: this prefix plus six letters or digits. */
export const WORK_PREFIX = 'muscle-atlas-bot-';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A count no daily limit reaches: what a corrupt state file loads as, so the cap fails closed. */
const LOCKED_COUNT = Number.MAX_SAFE_INTEGER;
const MAX_LOG_LINE = 4000;

/** `dir` as a private directory of ours: created 700 if missing, tightened to 700, never a symlink. */
export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${dir} 必須是一般資料夾（不能是符號連結）`);
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new Error(`${dir} 必須屬於目前的使用者`);
  if ((st.mode & 0o777) !== 0o700) chmodSync(dir, 0o700);
}

/** Writes `data` to a new 600-mode file (fails if it exists), flushed to disk. */
async function writeNew(path: string, data: string): Promise<void> {
  const fh = await open(path, 'wx', 0o600);
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
}

function validState(s: BotState): boolean {
  return (
    typeof s === 'object' &&
    s !== null &&
    Number.isSafeInteger(s.offset) &&
    s.offset >= 0 &&
    typeof s.day === 'string' &&
    (s.day === '' || DAY.test(s.day)) &&
    Number.isSafeInteger(s.count) &&
    s.count >= 0
  );
}

/**
 * One log line: no line breaks, control, format or bidi marks (no forged entries), secrets hidden,
 * then bounded. Redaction runs first so a secret across the length cut is still hidden whole.
 */
function logLine(line: string, secrets: string[]): string {
  const flat = String(line).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ');
  return Array.from(redact(flat, secrets)).slice(0, MAX_LOG_LINE).join('');
}

/**
 * The bot's on-disk state under `CONFIG_DIR` (700): `state.json` (600, replaced atomically),
 * `history/<time>-<random>.json` (600) and `bot.log` (600). Work dirs are `mkdtemp` dirs under
 * the OS temp dir, and only those this store created can be removed.
 */
export function createStore(opts: StoreOptions): Store {
  const dir = opts.dir ?? CONFIG_DIR;
  const secrets = opts.secrets.filter((s) => typeof s === 'string' && s !== '');
  const stdout = opts.stdout ?? ((l: string) => console.log(l));
  const now = opts.now ?? (() => new Date());
  const remove = opts.remove ?? ((d: string) => rm(d, { recursive: true, force: true }));
  const statePath = join(dir, 'state.json');
  const historyDir = join(dir, 'history');
  const logPath = join(dir, 'bot.log');
  const workDirs = new Set<string>();
  const historyIds = new Set<string>(); // file names this store wrote under history/

  ensurePrivateDir(dir);
  if (existsSync(logPath)) chmodSync(logPath, 0o600);

  const log = (line: string): void => {
    const text = `${now().toISOString()} ${logLine(line, secrets)}`;
    try {
      appendFileSync(logPath, text + '\n', { mode: 0o600 });
    } catch {
      // a full disk must not stop the bot; stdout still has the line
    }
    stdout(text);
  };

  return {
    async loadState() {
      let raw: string;
      try {
        raw = await readFile(statePath, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { offset: 0, day: '', count: 0 };
        throw err;
      }
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        log('state.json 損毀：今天不再分析（明天自動恢復）；要立即恢復請刪除 state.json');
        return { offset: 0, day: localDay(now()), count: LOCKED_COUNT };
      }
      const d = data as Record<string, unknown>;
      const offset = Number.isSafeInteger(d.offset) && (d.offset as number) >= 0 ? (d.offset as number) : 0;
      const day = typeof d.day === 'string' && DAY.test(d.day) ? d.day : '';
      if (day === '') return { offset, day: '', count: 0 }; // no day: takeSlot starts a fresh one anyway
      if (!Number.isSafeInteger(d.count) || (d.count as number) < 0) {
        // Fails closed like a corrupt file, with a count saveState accepts (never a crash loop).
        log('state.json 的次數損毀：這一天不再分析（隔天自動恢復）；要立即恢復請刪除 state.json');
        return { offset, day, count: LOCKED_COUNT };
      }
      return { offset, day, count: d.count as number };
    },

    async saveState(s) {
      if (!validState(s)) throw new Error('狀態資料不正確，未寫入');
      const tmp = join(dir, `.state.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
      try {
        await writeNew(tmp, JSON.stringify({ offset: s.offset, day: s.day, count: s.count }));
        await rename(tmp, statePath);
      } catch (err) {
        await rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
    },

    async appendHistory(entry) {
      ensurePrivateDir(historyDir);
      const stamp = now().toISOString().replace(/[:.]/g, '-');
      const id = `${stamp}-${randomBytes(4).toString('hex')}.json`;
      await writeNew(join(historyDir, id), JSON.stringify(entry, null, 2) + '\n');
      historyIds.add(id);
      return id;
    },

    async updateHistory(id, entry) {
      // Exact match against names this store wrote: never a path, never someone else's file.
      if (typeof id !== 'string' || !historyIds.has(id)) throw new Error('拒絕改寫：這不是機器人這次寫的歷史紀錄');
      ensurePrivateDir(historyDir);
      // A new 600 file (exclusive create, so never through a symlink), then renamed over the entry.
      const tmp = join(historyDir, `.${id}.${randomBytes(6).toString('hex')}.tmp`);
      try {
        await writeNew(tmp, JSON.stringify(entry, null, 2) + '\n');
        await rename(tmp, join(historyDir, id));
      } catch (err) {
        await rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
    },

    async makeWorkDir() {
      const d = await mkdtemp(join(tmpdir(), WORK_PREFIX)); // mode 700, unique name
      workDirs.add(d);
      return d;
    },

    async removeWorkDir(d) {
      // Exact string match against dirs this store made; the shape check is a second guard.
      const ours = typeof d === 'string' && workDirs.has(d) && dirname(d) === tmpdir() && basename(d).startsWith(WORK_PREFIX);
      if (!ours) throw new Error('拒絕刪除：這不是機器人建立的暫存資料夾');
      await remove(d);
      workDirs.delete(d);
    },

    log,
  };
}
