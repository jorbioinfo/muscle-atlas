import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { CONFIG_DIR, checkConfigFile, parseConfig } from './config.ts';
import type { BotConfig } from './types.ts';

export const CONFIG_PATH = join(CONFIG_DIR, 'config.json');
const MAX_CONFIG_BYTES = 64 * 1024;
const HINT = '設定步驟見 README 的「用 Telegram 分析攀岩影片」。';
/** Where Homebrew puts tools; launchd starts the bot with a short PATH that may lack them. */
const TOOL_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];

/** A startup problem whose message is safe to print as is: it never contains a config value. */
export class StartupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StartupError';
  }
}

const codeOf = (err: unknown): string => {
  const c = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof c === 'string' && /^[A-Z0-9_]{1,20}$/.test(c) ? c : '';
};

export interface ConfigFileDeps {
  stat: (path: string) => { mode: number; uid: number; size: number };
  read: (path: string) => string;
  uid: number;
}

const realFs: ConfigFileDeps = {
  stat: (p) => statSync(p), // follows a symlink: the target's owner and mode are what protect the secrets
  read: (p) => readFileSync(p, 'utf8'),
  uid: typeof process.getuid === 'function' ? process.getuid() : -1,
};

/**
 * Reads and checks the config file. Every failure is a `StartupError` in Chinese that says what to
 * fix and names the path or the field only: neither the file's text nor any value is ever echoed
 * (V8's JSON.parse message quotes the text, so it is replaced by a fixed one).
 */
export function loadConfigFile(path: string = CONFIG_PATH, fs: ConfigFileDeps = realFs): BotConfig {
  let st: { mode: number; uid: number; size: number };
  try {
    st = fs.stat(path);
  } catch (err) {
    if (codeOf(err) === 'ENOENT') {
      throw new StartupError(
        `找不到設定檔 ${path}。\n` +
          `請建立資料夾 ${dirname(path)}，把 bot/config.example.json 複製進去改名為 ${basename(path)}，填好內容後執行：chmod 600 ${path}\n${HINT}`,
      );
    }
    const code = codeOf(err);
    throw new StartupError(`讀不到設定檔 ${path}${code ? `（${code}）` : ''}。${HINT}`);
  }
  try {
    checkConfigFile(st, fs.uid);
  } catch (err) {
    throw new StartupError(`${err instanceof Error ? err.message : '設定檔權限不正確'}\n${HINT}`);
  }
  if (st.size > MAX_CONFIG_BYTES) throw new StartupError(`設定檔 ${path} 太大了，不像是機器人的設定檔。${HINT}`);

  let text: string;
  try {
    text = fs.read(path);
  } catch (err) {
    const code = codeOf(err);
    throw new StartupError(`讀不到設定檔 ${path}${code ? `（${code}）` : ''}。${HINT}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, '')); // a BOM some editors add is not an error
  } catch {
    throw new StartupError(
      `設定檔 ${path} 不是正確的 JSON 格式。常見原因：少了逗號或引號、最後一項後面多了逗號、用了「」或彎引號。\n` +
        `請對照 bot/config.example.json 修改。${HINT}`,
    );
  }
  try {
    return parseConfig(json);
  } catch (err) {
    throw new StartupError(`${err instanceof Error ? err.message : '設定檔內容不正確'}\n${HINT}`);
  }
}

export type IsExecutable = (path: string) => boolean;

const realIsExecutable: IsExecutable = (p) => {
  try {
    if (!statSync(p).isFile()) return false;
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** The absolute path of `name` in PATH's absolute directories or the Homebrew locations, else null. */
export function findTool(name: string, pathEnv: string | undefined, isExecutable: IsExecutable = realIsExecutable): string | null {
  const fromPath = (pathEnv ?? '').split(delimiter).filter((d) => d !== '' && isAbsolute(d)); // never '.' or relative dirs
  for (const dir of new Set([...fromPath, ...TOOL_DIRS])) {
    const candidate = join(dir, name);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

/** Absolute paths of ffmpeg and ffprobe, or a `StartupError` saying how to install them. */
export function findTools(pathEnv: string | undefined, isExecutable: IsExecutable = realIsExecutable): { ffmpeg: string; ffprobe: string } {
  const ffmpeg = findTool('ffmpeg', pathEnv, isExecutable);
  const ffprobe = findTool('ffprobe', pathEnv, isExecutable);
  if (!ffmpeg || !ffprobe) {
    throw new StartupError(`找不到 ${!ffmpeg ? 'ffmpeg' : 'ffprobe'}。請先安裝（用 Homebrew：brew install ffmpeg），再試一次。`);
  }
  return { ffmpeg, ffprobe };
}
