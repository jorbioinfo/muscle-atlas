import { APIConnectionTimeoutError } from '@anthropic-ai/sdk';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Analyst } from '../../bot/claude.ts';
import { AnalysisFormatError } from '../../bot/claude.ts';
import type { FrameExtractor } from '../../bot/frames.ts';
import { localDay, type BotState } from '../../bot/limits.ts';
import { estimateCostUsd, handleUpdate, runLoop, type PipelineDeps } from '../../bot/pipeline.ts';
import { MESSAGES } from '../../bot/reply.ts';
import type { Store } from '../../bot/store.ts';
import { TooBigError, type Incoming, type Telegram } from '../../bot/telegram.ts';
import type { BotConfig, RawAnalysis } from '../../bot/types.ts';
import { loadCatalog } from '../../src/data/load.ts';
import { decodeHighlightFragment } from '../../src/logic/link.ts';

// Built at runtime so no token- or key-shaped literal is committed.
const TOKEN = '123456' + ':' + 'TEST' + '_TOKEN_NOT_REAL';
const KEY = 'TEST' + '_API_KEY_NOT_REAL';
const OWNER = 4242;
const STRANGER = 777;
const CAPTION = '私人附註-CAPTION-MARKER';
const NOW = new Date(2026, 10, 30, 14, 0, 0);
const TODAY = localDay(NOW);

const catalog = loadCatalog();

const cfg = (over: Partial<BotConfig> = {}): BotConfig => ({
  telegramToken: TOKEN,
  anthropicApiKey: KEY,
  allowedUserId: OWNER,
  siteUrl: 'https://example.test/muscle-atlas/',
  model: 'claude-opus-5-5',
  effort: 'high',
  maxFrames: 40,
  frameLongSide: 768,
  dailyLimit: 20,
  maxVideoBytes: 20 * 1024 * 1024,
  ...over,
});

const goodRaw = (title = '右手側拉'): RawAnalysis => ({
  notClimbing: false,
  title,
  summary: '前臂屈肌與背闊肌出力最多。',
  targets: [
    { key: 'group:forearm-flexors', value: 0.9 },
    { key: 'latissimus-dorsi', value: 0.7 },
    { key: 'infraspinatus:L', value: 0.4 },
    { key: 'not-a-muscle', value: 0.5 },
  ],
  priorities: [{ key: 'latissimus-dorsi', reason: '拉身體上牆' }],
  confidence: 'medium',
  confidenceReason: '人在畫面中偏小',
});

const EXPECTED_TARGETS = { 'group:forearm-flexors': 0.9, 'latissimus-dorsi': 0.7, 'infraspinatus:L': 0.4 };

let nextId = 100;
function video(over: { from?: number; chat?: string; size?: number | null; id?: number } = {}): Incoming {
  const from = over.from ?? OWNER;
  return {
    updateId: over.id ?? nextId++,
    chatId: from,
    allowedCheck: { from: { id: from }, chat: { type: over.chat ?? 'private' } },
    kind: 'video',
    video: { fileId: 'FILE-' + from, fileSize: over.size === undefined ? 3_000_000 : over.size, caption: CAPTION },
    senderId: from,
  };
}
function command(cmd: string, from = OWNER, id = nextId++): Incoming {
  return {
    updateId: id,
    chatId: from,
    allowedCheck: { from: { id: from }, chat: { type: 'private' } },
    kind: 'command',
    command: cmd,
    senderId: from,
  };
}
function other(from = OWNER): Incoming {
  return {
    updateId: nextId++,
    chatId: from,
    allowedCheck: { from: { id: from }, chat: { type: 'private' } },
    kind: 'other',
    senderId: from,
  };
}

/** Everything the fakes do, in order, so tests can check what happened before what. */
type World = ReturnType<typeof world>;
const madeDirs: string[] = [];

function world(opts: { state?: BotState; raw?: RawAnalysis | (() => Promise<{ raw: RawAnalysis; usage: { input: number; output: number } }>) } = {}) {
  const events: string[] = [];
  const sent: { chatId: number; text: string }[] = [];
  const downloads: string[] = [];
  const analyses: { frames: number; caption: string; list: string }[] = [];
  const logs: string[] = [];
  const printed: string[] = [];
  const history: object[] = [];
  const removed: string[] = [];
  const saved: BotState[] = [];
  let state: BotState = opts.state ?? { offset: 0, day: TODAY, count: 0 };
  let active = 0;
  let maxActive = 0;

  const ctl = {
    download: async (_fileId: string, dest: string, _max: number): Promise<void> => {
      await writeFile(dest, Buffer.from('fake video'));
    },
    duration: 12,
    analyse: (opts.raw && typeof opts.raw === 'function'
      ? opts.raw
      : async () => ({ raw: (opts.raw as RawAnalysis | undefined) ?? goodRaw(), usage: { input: 50_000, output: 2_000 } })) as () => Promise<{
      raw: RawAnalysis;
      usage: { input: number; output: number };
    }>,
    saveFails: 0,
    send: async (_chatId: number, _text: string): Promise<void> => {},
    poll: [] as (Incoming[] | Error)[],
    onPollEmpty: (_signal: AbortSignal): Promise<Incoming[]> => new Promise(() => {}),
  };

  const telegram: Telegram = {
    async poll(offset, signal) {
      events.push(`poll:${offset}`);
      const next = ctl.poll.shift();
      if (next === undefined) return ctl.onPollEmpty(signal);
      if (next instanceof Error) throw next;
      return next;
    },
    async send(chatId, text) {
      events.push(`send:${text}`);
      await ctl.send(chatId, text);
      sent.push({ chatId, text });
    },
    async download(fileId, dest, max) {
      events.push('download');
      downloads.push(fileId);
      await ctl.download(fileId, dest, max);
    },
  };

  const frames: FrameExtractor = {
    async probe() {
      events.push('probe');
      return { durationSec: ctl.duration };
    },
    async extract(_video, timestamps, _longSide, outDir) {
      events.push('extract');
      const out: { path: string; t: number }[] = [];
      for (const [i, t] of timestamps.entries()) {
        const path = join(outDir, `frame-${i}.jpg`);
        await writeFile(path, Buffer.from([0xff, 0xd8, 0xff, 0xe0, i]));
        out.push({ path, t });
      }
      return out;
    },
  };

  const analyst: Analyst = {
    async analyse(fs, caption, list) {
      events.push('analyse');
      analyses.push({ frames: fs.length, caption, list });
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        await new Promise((r) => setTimeout(r, 5));
        return await ctl.analyse();
      } finally {
        active -= 1;
      }
    },
  };

  const store: Store = {
    async loadState() {
      return { ...state };
    },
    async saveState(s) {
      events.push(`save:${s.offset}/${s.count}`);
      if (ctl.saveFails > 0) {
        ctl.saveFails -= 1;
        throw new Error('disk full');
      }
      state = { ...s };
      saved.push({ ...s });
    },
    async appendHistory(entry) {
      events.push('history');
      history.push(entry);
      return String(history.length - 1);
    },
    async updateHistory(id, entry) {
      events.push('history-update');
      const i = Number(id);
      if (!Number.isInteger(i) || i < 0 || i >= history.length) throw new Error('unknown history id');
      history[i] = entry;
    },
    async makeWorkDir() {
      const d = await mkdtemp(join(tmpdir(), 'pipeline-test-'));
      madeDirs.push(d);
      events.push('mkdir');
      return d;
    },
    async removeWorkDir(d) {
      events.push('rmdir');
      removed.push(d);
      await rm(d, { recursive: true, force: true });
    },
    log(line) {
      logs.push(line);
    },
  };

  const deps: PipelineDeps = {
    cfg: cfg(),
    telegram,
    frames,
    analyst,
    store,
    catalog,
    now: () => NOW,
    print: (l) => printed.push(l),
    wait: async () => {},
  };

  return {
    deps,
    ctl,
    events,
    sent,
    texts: () => sent.map((s) => s.text),
    downloads,
    analyses,
    logs,
    printed,
    history,
    removed,
    saved,
    state: () => state,
    maxActive: () => maxActive,
  };
}

afterEach(async () => {
  for (const d of madeDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const noSecrets = (w: World) => {
  const all = [...w.logs, ...w.printed, ...w.texts(), JSON.stringify(w.history)].join('\n');
  expect(all).not.toContain(TOKEN);
  expect(all).not.toContain(KEY);
  expect(all).not.toContain(CAPTION);
};

describe('handleUpdate: owner video', () => {
  it('happy path: received, then the analysis with a link that decodes to the checked targets', async () => {
    const w = world();
    await handleUpdate(video(), w.deps);

    expect(w.texts()).toHaveLength(2);
    expect(w.texts()[0]).toBe(MESSAGES.received);
    const reply = w.texts()[1]!;
    expect(reply).toContain('依畫面推估，不是量測');
    expect(reply.length).toBeLessThanOrEqual(4096);
    const link = reply.split('\n').at(-1)!;
    expect(link.startsWith('https://example.test/muscle-atlas/#h=1.')).toBe(true);
    const file = await decodeHighlightFragment(new URL(link).hash);
    expect(file?.targets).toEqual(EXPECTED_TARGETS);
    expect(file?.title).toBe('右手側拉');

    // the caption reaches Claude (as context) and nowhere else
    expect(w.analyses).toHaveLength(1);
    expect(w.analyses[0]!.caption).toBe(CAPTION);
    expect(w.analyses[0]!.frames).toBe(12);
    expect(w.analyses[0]!.list).toContain('group:forearm-flexors');

    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);

    expect(w.history).toHaveLength(1);
    const h = w.history[0] as Record<string, unknown>;
    expect(h).toMatchObject({
      time: NOW.toISOString(),
      outcome: 'analysed',
      title: '右手側拉',
      targets: EXPECTED_TARGETS,
      confidence: 'medium',
      dropped: ['not-a-muscle'],
      usage: { inputTokens: 50_000, outputTokens: 2_000 },
      model: 'claude-opus-5-5',
    });
    expect(h.estimatedCostUsd).toBeCloseTo(0.24, 10);
    expect(Object.keys(h)).not.toContain('caption');
    expect(JSON.stringify(h)).not.toContain('frame-');
    expect(h.delivered).toBe(true);
    expect(w.state().count).toBe(1);
    noSecrets(w);
  });

  it('the paid result is in history (delivered false) before the analysis is sent, then marked delivered (M2)', async () => {
    const w = world();
    await handleUpdate(video(), w.deps);
    const analysisSend = w.events.findIndex((e) => e.startsWith('send:') && e.includes('#h=1.'));
    expect(w.events.indexOf('history')).toBeGreaterThanOrEqual(0);
    expect(w.events.indexOf('history')).toBeLessThan(analysisSend);
    expect(w.events.indexOf('history-update')).toBeGreaterThan(analysisSend);
    expect(w.history).toHaveLength(1);
    expect(w.history[0]).toMatchObject({ outcome: 'analysed', delivered: true, title: '右手側拉' });
  });

  it('takes the slot and saves it before replying, downloading or calling Claude', async () => {
    const w = world();
    await handleUpdate(video(), w.deps);
    const at = (e: string) => w.events.findIndex((x) => x.startsWith(e));
    expect(at('save:0/1')).toBeGreaterThanOrEqual(0);
    expect(at('save:0/1')).toBeLessThan(at(`send:${MESSAGES.received}`));
    expect(at(`send:${MESSAGES.received}`)).toBeLessThan(at('mkdir'));
    expect(at('mkdir')).toBeLessThan(at('download'));
    expect(at('download')).toBeLessThan(at('analyse'));
    expect(at('analyse')).toBeLessThan(at('rmdir'));
  });

  it('a long clip adds the sparse note', async () => {
    const w = world();
    w.ctl.duration = 240;
    await handleUpdate(video(), w.deps);
    expect(w.texts()[1]).toContain(MESSAGES.sparseNote);
    expect(w.analyses[0]!.frames).toBe(40);
  });

  it('declared size over the limit: tooBig only, no slot, no download, no Claude', async () => {
    const w = world();
    await handleUpdate(video({ size: 25 * 1024 * 1024 }), w.deps);
    expect(w.texts()).toEqual([MESSAGES.tooBig]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
    expect(w.saved).toEqual([]);
  });

  it('download throws TooBigError: received, tooBig; work dir removed', async () => {
    const w = world();
    w.ctl.download = async () => {
      throw new TooBigError();
    };
    await handleUpdate(video({ size: null }), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.tooBig]);
    expect(w.analyses).toEqual([]);
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
  });

  it('not climbing: received, notClimbing, no link; work dir removed', async () => {
    const w = world({ raw: { ...goodRaw(), notClimbing: true } });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.notClimbing]);
    expect(w.texts().join('')).not.toContain('#h=');
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.history).toHaveLength(1);
    expect(w.history[0]).toMatchObject({ outcome: 'not-climbing', usage: { inputTokens: 50_000, outputTokens: 2_000 } });
  });

  it('nothing valid in the answer: received, failed; work dir removed (M10)', async () => {
    const w = world({ raw: { ...goodRaw(), targets: [{ key: 'nope', value: 0.5 }] } });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.history[0]).toMatchObject({ outcome: 'nothing-valid' });
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.state().count).toBe(1);
  });

  it('analyst throws an error carrying the secrets: received, failed; log redacted; work dir removed', async () => {
    const w = world({
      raw: async () => {
        throw new Error(`boom https://api.telegram.org/bot${TOKEN}/getFile key=${KEY}`);
      },
    });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.logs.some((l) => l.includes('boom'))).toBe(true);
    noSecrets(w);
  });

  it('a Claude timeout is an ordinary failure', async () => {
    const w = world({
      raw: async () => {
        throw new APIConnectionTimeoutError();
      },
    });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.removed).toHaveLength(1);
  });

  it('an unusable Claude answer is recorded with its usage', async () => {
    const w = world({
      raw: async () => {
        throw new AnalysisFormatError('格式不符', { input: 1_000_000, output: 0 });
      },
    });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.history[0]).toMatchObject({ outcome: 'format-error', estimatedCostUsd: 4 });
    expect(w.removed).toHaveLength(1); // M10: work dir removed on the format-error path too
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.state().count).toBe(1);
  });

  it('a reply that cannot fit (composeReply throws): received, failed — never an over-long send', async () => {
    const w = world();
    w.deps.cfg = cfg({ siteUrl: 'https://example.test/' + 'a'.repeat(5000) + '/' });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.sent.every((s) => s.text.length <= 4096)).toBe(true);
    expect(w.removed).toHaveLength(1);
  });

  it('failing to send the analysis: tries failed, logs, still removes the work dir; the paid result stays in history (M2, M10)', async () => {
    const w = world();
    let n = 0;
    w.ctl.send = async () => {
      n += 1;
      if (n >= 2) throw new Error(`send failed bot${TOKEN}`);
    };
    await handleUpdate(video(), w.deps);
    const attempts = w.events.filter((e) => e.startsWith('send:'));
    expect(attempts).toHaveLength(3);
    expect(attempts[0]).toBe(`send:${MESSAGES.received}`);
    expect(attempts[1]).toContain('#h=1.');
    expect(attempts[2]).toBe(`send:${MESSAGES.failed}`);
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.logs.length).toBeGreaterThan(0);
    expect(w.history).toHaveLength(1);
    expect(w.history[0]).toMatchObject({ outcome: 'analysed', delivered: false, title: '右手側拉', targets: EXPECTED_TARGETS });
    expect(w.events).not.toContain('history-update');
    expect(w.state().count).toBe(1); // Claude was paid: the slot stays used
    noSecrets(w);
  });

  it('a reply that cannot be built after Claude answered still keeps the paid result in history (M2)', async () => {
    const w = world();
    w.deps.cfg = cfg({ siteUrl: 'https://example.test/' + 'a'.repeat(5000) + '/' });
    await handleUpdate(video(), w.deps);
    expect(w.history).toHaveLength(1);
    expect(w.history[0]).toMatchObject({ outcome: 'analysed', delivered: false });
  });

  it('a history write failure before sending does not stop the reply', async () => {
    const w = world();
    w.deps.store.appendHistory = async () => {
      throw new Error('disk full');
    };
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toHaveLength(2);
    expect(w.texts()[1]).toContain('#h=1.');
    expect(w.events).not.toContain('history-update');
  });

  it('a history write failure after the reply is only logged (no second reply)', async () => {
    const w = world();
    w.deps.store.updateHistory = async () => {
      throw new Error('disk full');
    };
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toHaveLength(2);
    expect(w.texts()[1]).toContain('#h=1.');
    expect(w.logs.some((l) => l.includes('disk full'))).toBe(true);
  });

  it('a generic download failure (not TooBigError): received, failed; work dir removed; slot given back (M10, V1)', async () => {
    const w = world();
    w.ctl.download = async () => {
      throw new Error('Telegram getFile：連線失敗');
    };
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.analyses).toEqual([]);
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
    expect(w.state()).toEqual({ offset: 0, day: TODAY, count: 0 });
    expect(w.saved.map((s) => s.count)).toEqual([1, 0]); // taken and saved first, given back after
  });

  it('a too-big download and an ffmpeg failure also give the slot back (V1)', async () => {
    const big = world({ state: { offset: 0, day: TODAY, count: 3 } });
    big.ctl.download = async () => {
      throw new TooBigError();
    };
    await handleUpdate(video({ size: null }), big.deps);
    expect(big.texts()).toEqual([MESSAGES.received, MESSAGES.tooBig]);
    expect(big.state().count).toBe(3);

    const ff = world({ state: { offset: 0, day: TODAY, count: 3 } });
    ff.deps.frames.probe = async () => {
      throw new Error('ffprobe 失敗');
    };
    await handleUpdate(video(), ff.deps);
    expect(ff.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(ff.analyses).toEqual([]);
    expect(ff.state().count).toBe(3);
  });

  it('once Claude was called the slot stays used, whatever happens next (V1)', async () => {
    const w = world({
      raw: async () => {
        throw new Error('overloaded');
      },
    });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.state().count).toBe(1);
    expect(w.saved.map((s) => s.count)).toEqual([1]);
  });

  it('giving the slot back never goes below 0, never touches another day, never lifts a locked count (V1)', async () => {
    for (const midway of [
      { offset: 0, day: TODAY, count: 0 },
      { offset: 0, day: '2026-12-01', count: 0 },
      { offset: 0, day: TODAY, count: Number.MAX_SAFE_INTEGER },
    ]) {
      const w = world();
      w.ctl.download = async () => {
        await w.deps.store.saveState(midway); // the state changed while the video was downloading
        throw new Error('down');
      };
      await handleUpdate(video(), w.deps);
      expect(w.state()).toEqual(midway);
    }
  });

  it('a failure to give the slot back is only logged', async () => {
    const w = world();
    w.ctl.download = async () => {
      w.ctl.saveFails = 1;
      throw new Error('down');
    };
    await expect(handleUpdate(video(), w.deps)).resolves.toBeUndefined();
    expect(w.texts()).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(w.state().count).toBe(1); // fails closed: the slot stays used
    expect(w.logs.some((l) => l.includes('disk full'))).toBe(true);
  });

  it('a failed `received` send: no work dir, no download, no Claude; slot given back (M10, V1)', async () => {
    const w = world();
    w.ctl.send = async () => {
      throw new Error('network');
    };
    await handleUpdate(video(), w.deps);
    expect(w.events.filter((e) => e === 'mkdir')).toEqual([]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
    expect(w.state().count).toBe(0);
  });

  it('the slot cannot be saved: failed, no download, no Claude', async () => {
    const w = world();
    w.ctl.saveFails = 1;
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.failed]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
  });

  it('21st video of the day: dailyLimit only, no download', async () => {
    const w = world({ state: { offset: 5, day: TODAY, count: 20 } });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.dailyLimit]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
  });

  it('a new day restarts the count', async () => {
    const w = world({ state: { offset: 5, day: '2026-11-29', count: 20 } });
    await handleUpdate(video(), w.deps);
    expect(w.texts()[0]).toBe(MESSAGES.received);
    expect(w.state()).toEqual({ offset: 5, day: TODAY, count: 1 });
  });

  it('a locked (corrupt) count stays refused', async () => {
    const w = world({ state: { offset: 5, day: TODAY, count: Number.MAX_SAFE_INTEGER } });
    await handleUpdate(video(), w.deps);
    expect(w.texts()).toEqual([MESSAGES.dailyLimit]);
  });
});

describe('handleUpdate: commands and other messages', () => {
  it('/help and /start → help; a sticker → notVideo; unknown command → notVideo', async () => {
    const w = world();
    await handleUpdate(command('/help'), w.deps);
    await handleUpdate(command('/start'), w.deps);
    await handleUpdate(other(), w.deps);
    await handleUpdate(command('/foo'), w.deps);
    expect(w.texts()).toEqual([MESSAGES.help, MESSAGES.help, MESSAGES.notVideo, MESSAGES.notVideo]);
    expect(w.sent.every((s) => s.chatId === OWNER)).toBe(true);
  });

  it('a failed send of a fixed reply is logged, not thrown', async () => {
    const w = world();
    w.ctl.send = async () => {
      throw new Error('network');
    };
    await expect(handleUpdate(command('/help'), w.deps)).resolves.toBeUndefined();
    expect(w.logs.some((l) => l.includes('network'))).toBe(true);
  });
});

describe('handleUpdate: strangers', () => {
  it('stranger video: zero sends, zero downloads, zero Claude calls, no state change', async () => {
    const w = world();
    await handleUpdate(video({ from: STRANGER }), w.deps);
    expect(w.sent).toEqual([]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
    expect(w.saved).toEqual([]);
    expect(w.printed).toEqual([]);
    expect(w.logs).toHaveLength(1);
    expect(w.logs[0]).toContain(String(STRANGER));
    noSecrets(w);
  });

  it('stranger /start, /help and stickers: nothing sent', async () => {
    const w = world();
    await handleUpdate(command('/start', STRANGER), w.deps);
    await handleUpdate(command('/help', STRANGER), w.deps);
    await handleUpdate(other(STRANGER), w.deps);
    expect(w.sent).toEqual([]);
    expect(w.printed).toEqual([]);
  });

  it('the owner in a group chat is not served', async () => {
    const w = world();
    await handleUpdate(video({ chat: 'group' }), w.deps);
    expect(w.sent).toEqual([]);
    expect(w.downloads).toEqual([]);
  });

  it('pairing mode /start: zero sends; stdout shows the local time and the sender id (T7.1)', async () => {
    const w = world();
    w.deps.cfg = cfg({ allowedUserId: null });
    await handleUpdate(command('/start', STRANGER), w.deps);
    expect(w.sent).toEqual([]);
    expect(w.printed).toEqual([`[14:00:00] 你的 Telegram 編號：${STRANGER}`]);
  });

  it('pairing mode /start in a group chat prints nothing and sends nothing (M10)', async () => {
    const w = world();
    w.deps.cfg = cfg({ allowedUserId: null });
    for (const type of ['group', 'supergroup', 'channel']) {
      await handleUpdate({ ...command('/start', OWNER), chatId: -100, allowedCheck: { from: { id: OWNER }, chat: { type } } }, w.deps);
    }
    expect(w.printed).toEqual([]);
    expect(w.sent).toEqual([]);
  });

  it('pairing mode: videos and other commands are not served and print nothing', async () => {
    const w = world();
    w.deps.cfg = cfg({ allowedUserId: null });
    await handleUpdate(video({ from: OWNER }), w.deps);
    await handleUpdate(command('/help', OWNER), w.deps);
    expect(w.sent).toEqual([]);
    expect(w.downloads).toEqual([]);
    expect(w.analyses).toEqual([]);
    expect(w.printed).toEqual([]);
  });
});

describe('runLoop', () => {
  /** Ends the loop when the queued polls run out. */
  const stopWhenDrained = (w: World, ac: AbortController) => {
    w.ctl.onPollEmpty = async () => {
      ac.abort();
      throw new DOMException('stopped', 'AbortError');
    };
  };

  it('three queued videos: one analysis at a time, replies in order, offset = last id + 1', async () => {
    const titles = ['第一段', '第二段', '第三段'];
    let i = 0;
    const w = world({ raw: async () => ({ raw: goodRaw(titles[i++]), usage: { input: 1, output: 1 } }) });
    const ac = new AbortController();
    w.ctl.poll = [[video({ id: 501 }), video({ id: 502 }), video({ id: 503 })]];
    stopWhenDrained(w, ac);

    await runLoop(w.deps, ac.signal);

    expect(w.maxActive()).toBe(1);
    const t = w.texts();
    expect(t).toHaveLength(6);
    expect([t[0], t[2], t[4]]).toEqual([MESSAGES.received, MESSAGES.received, MESSAGES.received]);
    expect(t[1]).toContain('【第一段】');
    expect(t[3]).toContain('【第二段】');
    expect(t[5]).toContain('【第三段】');
    expect(w.state().offset).toBe(504);
    expect(w.state().count).toBe(3);
    expect(w.events).toContain('poll:504');
  });

  it('saves the offset before handling each update', async () => {
    const w = world();
    const ac = new AbortController();
    w.ctl.poll = [[video({ id: 601 })]];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    const save = w.events.indexOf('save:602/0');
    expect(save).toBeGreaterThanOrEqual(0);
    expect(save).toBeLessThan(w.events.indexOf(`send:${MESSAGES.received}`));
  });

  it('handles updates in update_id order and skips ids below the saved offset', async () => {
    const w = world({ state: { offset: 700, day: TODAY, count: 0 } });
    const ac = new AbortController();
    w.ctl.poll = [[command('/help', OWNER, 702), command('/start', OWNER, 699), command('/foo', OWNER, 701)]];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    expect(w.texts()).toEqual([MESSAGES.notVideo, MESSAGES.help]);
    expect(w.state().offset).toBe(703);
  });

  it('a stranger update still advances the offset', async () => {
    const w = world();
    const ac = new AbortController();
    w.ctl.poll = [[video({ id: 801, from: STRANGER })]];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    expect(w.sent).toEqual([]);
    expect(w.analyses).toEqual([]);
    expect(w.state().offset).toBe(802);
  });

  it('a Claude timeout does not stop the loop', async () => {
    let n = 0;
    const w = world({
      raw: async () => {
        n += 1;
        if (n === 1) throw new APIConnectionTimeoutError();
        return { raw: goodRaw(), usage: { input: 1, output: 1 } };
      },
    });
    const ac = new AbortController();
    w.ctl.poll = [[video({ id: 901 })], [video({ id: 902 })]];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    const t = w.texts();
    expect(t.slice(0, 2)).toEqual([MESSAGES.received, MESSAGES.failed]);
    expect(t[2]).toBe(MESSAGES.received);
    expect(t[3]).toContain('#h=1.');
    expect(w.state().offset).toBe(903);
  });

  it('the analyst hangs, then the signal aborts: resolves, offset already past the update, work dir removed', async () => {
    let started!: () => void;
    const begun = new Promise<void>((r) => (started = r));
    const w = world({
      raw: () => {
        started();
        return new Promise(() => {}); // never settles
      },
    });
    const ac = new AbortController();
    w.ctl.poll = [[video({ id: 1001 })]];
    const done = runLoop(w.deps, ac.signal);
    await begun;
    expect(w.state().offset).toBe(1002);
    ac.abort();
    await expect(done).resolves.toBeUndefined();
    expect(w.state().offset).toBe(1002);
    expect(w.removed).toHaveLength(1);
    expect(existsSync(w.removed[0]!)).toBe(false);
  });

  it('poll errors back off 5 s, doubling to 60 s, and reset after a good poll; errors are logged redacted', async () => {
    const w = world();
    const ac = new AbortController();
    const waits: number[] = [];
    w.deps.wait = async (ms) => {
      waits.push(ms);
    };
    const err = () => new Error(`HTTP 502 bot${TOKEN}`);
    w.ctl.poll = [err(), err(), err(), err(), err(), err(), [], err()];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    expect(waits).toEqual([5000, 10000, 20000, 40000, 60000, 60000, 5000]);
    expect(w.logs.some((l) => l.includes('HTTP 502'))).toBe(true);
    noSecrets(w);
  });

  it('the offset cannot be saved: the update is not handled, the loop backs off and polls again', async () => {
    const w = world();
    const ac = new AbortController();
    const waits: number[] = [];
    w.deps.wait = async (ms) => {
      waits.push(ms);
    };
    w.ctl.saveFails = 1;
    w.ctl.poll = [[command('/help', OWNER, 1101)], [command('/help', OWNER, 1101)]];
    stopWhenDrained(w, ac);
    await runLoop(w.deps, ac.signal);
    expect(w.texts()).toEqual([MESSAGES.help]);
    expect(waits).toEqual([5000]);
    expect(w.events.filter((e) => e === 'poll:0')).toHaveLength(2);
    expect(w.state().offset).toBe(1102);
  });

  it('an abort during the back-off wait ends the loop', async () => {
    const w = world();
    const ac = new AbortController();
    w.deps.wait = async () => {
      ac.abort();
    };
    w.ctl.poll = [new Error('down')];
    await expect(runLoop(w.deps, ac.signal)).resolves.toBeUndefined();
  });

  it('an already-aborted signal returns without polling', async () => {
    const w = world();
    const ac = new AbortController();
    ac.abort();
    await runLoop(w.deps, ac.signal);
    expect(w.events.filter((e) => e.startsWith('poll'))).toEqual([]);
  });
});

describe('estimateCostUsd', () => {
  it('uses the per-model price table (USD per million tokens)', () => {
    const m = { input: 1_000_000, output: 1_000_000 };
    expect(estimateCostUsd('claude-opus-5-5', m)).toBeCloseTo(24, 10);
    expect(estimateCostUsd('claude-sonnet-5-5', m)).toBeCloseTo(12, 10);
    expect(estimateCostUsd('claude-haiku-5-5', m)).toBeCloseTo(0.6, 10);
    expect(estimateCostUsd('claude-fable-5-2', m)).toBeCloseTo(48, 10);
  });
  it('unknown model or missing usage → null', () => {
    expect(estimateCostUsd('some-other-model', { input: 1, output: 1 })).toBeNull();
    expect(estimateCostUsd('claude-opus-5-5', null)).toBeNull();
  });
});
