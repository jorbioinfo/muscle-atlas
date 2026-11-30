import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Catalog } from '../src/data/types.ts';
import { buildHighlightUrl } from '../src/logic/link.ts';
import { isAllowed } from './access.ts';
import { catalogPromptList, checkAnalysis } from './analysis.ts';
import { AnalysisFormatError, type Analyst } from './claude.ts';
import type { FrameExtractor } from './frames.ts';
import { localDay, takeSlot } from './limits.ts';
import { redact } from './redact.ts';
import { MESSAGES, composeReply } from './reply.ts';
import { isSparse, planFrames } from './sampling.ts';
import type { Store } from './store.ts';
import { TooBigError, type Incoming, type Telegram } from './telegram.ts';
import type { BotConfig, CheckedAnalysis } from './types.ts';

export interface PipelineDeps {
  cfg: BotConfig;
  telegram: Telegram;
  frames: FrameExtractor;
  analyst: Analyst;
  store: Store;
  catalog: Catalog;
  now: () => Date;
  /** Where the pairing-mode id line goes; default stdout. */
  print?: (line: string) => void;
  /** The back-off pause after a poll error; default an abortable timer. Injectable for tests. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

type Usage = { input: number; output: number };

const TELEGRAM_MAX = 4096;
const BACKOFF_FIRST_MS = 5_000;
const BACKOFF_MAX_MS = 60_000;
const MAX_ERROR_LOG = 500;
const VIDEO_NAME = 'video';

/** USD per million tokens (input, output). Used only for the estimate written to history. */
const PRICES: Readonly<Record<string, { input: number; output: number }>> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-fable-5-2': { input: 8, output: 40 },
};
const COST_NOTE = '依公開單價與 token 數推估，不是帳單金額';

/** An estimate from list prices; null for a model not in the table or unknown usage. */
export function estimateCostUsd(model: string, usage: Usage | null): number | null {
  const p = Object.hasOwn(PRICES, model) ? PRICES[model] : undefined;
  if (!p || !usage) return null;
  return Math.round(((usage.input * p.input + usage.output * p.output) / 1_000_000) * 1e6) / 1e6;
}

/** An error as one log-safe text: name and message only (no stack, no cause), secrets hidden, bounded. */
function describe(err: unknown, cfg: BotConfig): string {
  const text = err instanceof Error ? `${err.name}：${err.message}` : '非 Error 的例外';
  return Array.from(redact(text, [cfg.telegramToken, cfg.anthropicApiKey])).slice(0, MAX_ERROR_LOG).join('');
}

/** Sends one reply; a failure is logged, never thrown. Never sends more than Telegram's limit. */
async function reply(deps: PipelineDeps, chatId: number, text: string): Promise<boolean> {
  if (text.length > TELEGRAM_MAX) {
    deps.store.log('回覆超過 Telegram 長度上限，未送出');
    return false;
  }
  try {
    await deps.telegram.send(chatId, text);
    return true;
  } catch (err) {
    deps.store.log(`回覆送出失敗：${describe(err, deps.cfg)}`);
    return false;
  }
}

function usageEntry(usage: Usage | null, model: string) {
  return {
    usage: usage ? { inputTokens: usage.input, outputTokens: usage.output } : null,
    estimatedCostUsd: estimateCostUsd(model, usage),
    costNote: COST_NOTE,
    model,
  };
}

/**
 * History is bookkeeping: a write failure is logged and never changes what the owner was told.
 * Returns the entry's id, or null when it could not be written.
 */
async function record(deps: PipelineDeps, entry: object): Promise<string | null> {
  try {
    return await deps.store.appendHistory(entry);
  } catch (err) {
    deps.store.log(`歷史紀錄寫入失敗：${describe(err, deps.cfg)}`);
    return null;
  }
}

/** Replaces a history entry written by `record`; a failure is only logged. */
async function rewrite(deps: PipelineDeps, id: string, entry: object): Promise<void> {
  try {
    await deps.store.updateHistory(id, entry);
  } catch (err) {
    deps.store.log(`歷史紀錄更新失敗：${describe(err, deps.cfg)}`);
  }
}

/**
 * Gives back the daily slot `handleUpdate` took for this video, for a failure before Claude was
 * called (nothing was spent). Only a slot of `day`, never below 0, never a locked or over-limit
 * count: a doubt keeps the slot used (fail closed). Never throws.
 */
async function giveSlotBack(deps: PipelineDeps, day: string): Promise<void> {
  try {
    const s = await deps.store.loadState();
    if (s.day !== day || !Number.isSafeInteger(s.count) || s.count < 1 || s.count > deps.cfg.dailyLimit) return;
    await deps.store.saveState({ ...s, count: s.count - 1 });
    deps.store.log('還沒送去分析就失敗了，這次不算今天的次數');
  } catch (err) {
    deps.store.log(`今天的次數沒能退回（這次仍算一次）：${describe(err, deps.cfg)}`);
  }
}

/** Local wall-clock time `HH:MM:SS`, as the owner's phone shows it. */
function localClock(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function analysedEntry(deps: PipelineDeps, a: CheckedAnalysis, usage: Usage) {
  // No caption, no frames, no video: only what the reply and the link already contain, plus cost.
  return {
    time: deps.now().toISOString(),
    outcome: 'analysed',
    title: a.title,
    summary: a.summary,
    targets: a.file.targets,
    priorities: a.priorities,
    confidence: a.confidence,
    confidenceReason: a.confidenceReason,
    dropped: a.dropped,
    ...usageEntry(usage, deps.cfg.model),
  };
}

/**
 * Download → frames → Claude → checked answer → history → reply. Runs only after the owner check,
 * the size check and a saved daily slot of `slotDay`. A failure before Claude is called gives that
 * slot back; once Claude is called it stays used. A checked (paid) result is written to history
 * before it is sent, then marked delivered. The work dir is removed on every path.
 */
async function analyseVideo(u: Incoming, deps: PipelineDeps, slotDay: string): Promise<void> {
  const { cfg, store } = deps;
  const v = u.video!;
  let dir: string | null = null;
  let done = false; // the final reply went out: later failures are only logged
  let spending = false; // Claude has been called: the slot is never given back from here on
  try {
    if (!(await reply(deps, u.chatId, MESSAGES.received))) throw new Error('「收到影片」訊息送不出去');
    dir = await store.makeWorkDir();
    const videoPath = join(dir, VIDEO_NAME);
    await deps.telegram.download(v.fileId, videoPath, cfg.maxVideoBytes);
    const { durationSec } = await deps.frames.probe(videoPath);
    const timestamps = planFrames(durationSec, cfg.maxFrames);
    const extracted = await deps.frames.extract(videoPath, timestamps, cfg.frameLongSide, dir);
    const jpegs: { jpeg: Buffer; t: number }[] = [];
    for (const f of extracted) {
      if (dirname(f.path) !== dir) throw new Error('畫面檔不在暫存資料夾裡');
      jpegs.push({ jpeg: await readFile(f.path), t: f.t });
    }

    let result: Awaited<ReturnType<Analyst['analyse']>>;
    spending = true;
    try {
      result = await deps.analyst.analyse(jpegs, v.caption, catalogPromptList(deps.catalog));
    } catch (err) {
      if (err instanceof AnalysisFormatError) {
        await record(deps, { time: deps.now().toISOString(), outcome: 'format-error', ...usageEntry(err.usage, cfg.model) });
      }
      throw err;
    }

    const checked = checkAnalysis(result.raw, deps.catalog);
    if ('failed' in checked) {
      await record(deps, { time: deps.now().toISOString(), outcome: checked.failed, ...usageEntry(result.usage, cfg.model) });
      store.log(checked.failed === 'not-climbing' ? '分析結果：不是攀岩' : '分析結果：沒有可用的肌肉代號');
      done = true;
      await reply(deps, u.chatId, checked.failed === 'not-climbing' ? MESSAGES.notClimbing : MESSAGES.failed);
      return;
    }

    // The paid result is kept before anything can fail to deliver it: history says whether it was sent.
    const entry = analysedEntry(deps, checked, result.usage);
    const historyId = await record(deps, { ...entry, delivered: false });

    const link = await buildHighlightUrl(cfg.siteUrl, checked.file);
    const text = composeReply(checked, link, { sparse: isSparse(durationSec, cfg.maxFrames) });
    if (text.length > TELEGRAM_MAX) throw new Error('回覆超過 Telegram 的長度上限');
    await deps.telegram.send(u.chatId, text);
    done = true;
    store.log(
      `分析完成：${Object.keys(checked.file.targets).length} 個目標，略過 ${checked.dropped.length} 個代號，` +
        `token ${result.usage.input}/${result.usage.output}`,
    );
    if (historyId !== null) await rewrite(deps, historyId, { ...entry, delivered: true });
  } catch (err) {
    store.log(`分析失敗：${describe(err, cfg)}`);
    if (!spending) await giveSlotBack(deps, slotDay);
    if (!done) await reply(deps, u.chatId, err instanceof TooBigError ? MESSAGES.tooBig : MESSAGES.failed);
  } finally {
    if (dir !== null) {
      try {
        await store.removeWorkDir(dir);
      } catch (err) {
        store.log(`暫存資料夾刪除失敗：${describe(err, cfg)}`);
      }
    }
  }
}

/**
 * One Telegram update. Order for a video: owner check (before anything else), declared size,
 * daily slot taken AND saved, then `received` and the work (which gives the slot back only for a
 * failure before Claude is called). Never throws.
 */
export async function handleUpdate(u: Incoming, deps: PipelineDeps): Promise<void> {
  const { cfg, store } = deps;
  try {
    if (!isAllowed(u.allowedCheck, cfg)) {
      store.log(`略過非擁有者的訊息（傳送者 ${u.senderId ?? '不明'}）`);
      const pairing =
        cfg.allowedUserId === null &&
        u.kind === 'command' &&
        u.command === '/start' &&
        u.allowedCheck.chat.type === 'private' &&
        typeof u.senderId === 'number' &&
        Number.isSafeInteger(u.senderId);
      // Local time, so the owner can match the line to the /start they just sent.
      if (pairing) (deps.print ?? console.log)(`[${localClock(deps.now())}] 你的 Telegram 編號：${u.senderId}`);
      return;
    }

    if (u.kind === 'command') {
      const known = u.command === '/start' || u.command === '/help';
      await reply(deps, u.chatId, known ? MESSAGES.help : MESSAGES.notVideo);
      return;
    }
    if (u.kind !== 'video' || !u.video) {
      await reply(deps, u.chatId, MESSAGES.notVideo);
      return;
    }

    const size = u.video.fileSize;
    if (size !== null && size > cfg.maxVideoBytes) {
      await reply(deps, u.chatId, MESSAGES.tooBig);
      return;
    }

    // The slot is saved before any spending, so a crash mid-analysis still counts it.
    const today = localDay(deps.now());
    try {
      const slot = takeSlot(await store.loadState(), today, cfg.dailyLimit);
      if (!slot.ok) {
        store.log('今天的分析次數已用完');
        await reply(deps, u.chatId, MESSAGES.dailyLimit);
        return;
      }
      await store.saveState(slot.state);
    } catch (err) {
      store.log(`次數紀錄失敗，這次不分析：${describe(err, cfg)}`);
      await reply(deps, u.chatId, MESSAGES.failed);
      return;
    }

    await analyseVideo(u, deps, today);
  } catch (err) {
    store.log(`處理訊息失敗：${describe(err, cfg)}`);
  }
}

function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

/** Resolves with `work` or as soon as `signal` aborts, whichever comes first; leaves no listener behind. */
function untilAbort(work: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      signal.removeEventListener('abort', done);
      resolve();
    };
    signal.addEventListener('abort', done, { once: true });
    work.then(done, done);
  });
}

/**
 * Polls and handles updates strictly one at a time in `update_id` order. Before each update the
 * offset `update_id + 1` is saved, so neither a finished nor a crashed video is handled twice.
 * Poll errors back off 5 s → 60 s. Resolves once `signal` aborts, even mid-analysis; the work dir
 * of an analysis still running then is removed here.
 */
export async function runLoop(deps: PipelineDeps, signal: AbortSignal): Promise<void> {
  const { store } = deps;
  const wait = deps.wait ?? abortableWait;

  // Work dirs made by the update in progress, so an abort can remove them.
  const live = new Set<string>();
  const tracked: Store = {
    loadState: () => store.loadState(),
    saveState: (s) => store.saveState(s),
    appendHistory: (e) => store.appendHistory(e),
    updateHistory: (id, e) => store.updateHistory(id, e),
    log: (l) => store.log(l),
    async makeWorkDir() {
      const d = await store.makeWorkDir();
      live.add(d);
      return d;
    },
    async removeWorkDir(d) {
      if (!live.delete(d)) return; // already removed on abort
      await store.removeWorkDir(d);
    },
  };
  const loopDeps: PipelineDeps = { ...deps, store: tracked };

  let offset = (await store.loadState()).offset;
  let backoff = BACKOFF_FIRST_MS;
  const backOff = async () => {
    await wait(backoff, signal);
    backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
  };

  while (!signal.aborted) {
    let updates: Incoming[];
    try {
      updates = await deps.telegram.poll(offset, signal);
    } catch (err) {
      if (signal.aborted) break;
      store.log(`接收訊息失敗，稍後重試：${describe(err, deps.cfg)}`);
      await backOff();
      continue;
    }
    backoff = BACKOFF_FIRST_MS;

    for (const u of [...updates].sort((a, b) => a.updateId - b.updateId)) {
      if (signal.aborted) break;
      if (!Number.isSafeInteger(u.updateId) || u.updateId < offset) continue;
      try {
        const s = await store.loadState();
        await store.saveState({ ...s, offset: u.updateId + 1 });
      } catch (err) {
        // Without a saved offset a crash could repeat this update: do not handle it yet.
        store.log(`無法儲存進度，稍後重試：${describe(err, deps.cfg)}`);
        await backOff();
        break;
      }
      offset = u.updateId + 1;
      await untilAbort(handleUpdate(u, loopDeps), signal);
    }
  }

  for (const d of [...live]) {
    live.delete(d);
    try {
      await store.removeWorkDir(d);
    } catch (err) {
      store.log(`暫存資料夾刪除失敗：${describe(err, deps.cfg)}`);
    }
  }
}
