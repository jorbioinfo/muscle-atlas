/**
 * Entry point: `npm run bot` runs the bot, `npm run bot:check` only checks the setup.
 * Reads ~/.muscle-atlas-bot/config.json; never prints a config value (not even the non-secret
 * ones) or a stack trace.
 */
import { loadCatalog } from '../src/data/load.ts';
import { createAnalyst } from './claude.ts';
import { createFrameExtractor } from './frames.ts';
import { runLoop } from './pipeline.ts';
import { redact } from './redact.ts';
import { createStore } from './store.ts';
import { createTelegram } from './telegram.ts';
import { StartupError, findTools, loadConfigFile } from './startup.ts';

const secrets: string[] = [];

/** Prints a message (secrets hidden, no stack) and exits 1. */
function fail(message: string): never {
  process.stderr.write(redact(message, secrets) + '\n');
  process.exit(1);
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : '');

// Anything unexpected: a one-line message, never a stack trace (which can quote source and data).
process.on('uncaughtException', (err) => fail(`機器人發生未預期的錯誤：${messageOf(err)}`));
process.on('unhandledRejection', (err) => fail(`機器人發生未預期的錯誤：${messageOf(err)}`));

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--check')) fail('不認得的參數。用法：npm run bot（執行）或 npm run bot:check（只檢查設定）');
  const checkOnly = args.includes('--check');

  const cfg = loadConfigFile();
  secrets.push(cfg.telegramToken, cfg.anthropicApiKey);
  const tools = findTools(process.env.PATH);
  const catalog = loadCatalog();
  const telegram = createTelegram(cfg.telegramToken);

  const who =
    cfg.allowedUserId === null
      ? '目前是配對模式：在 Telegram 對你的機器人傳 /start，這裡會顯示你的 Telegram 編號；把它填進設定檔的 allowedUserId 再重新啟動。配對前機器人不回覆任何人。'
      : '只回覆設定檔 allowedUserId 那個帳號的私訊。';

  if (checkOnly) {
    let me: { id: number; username: string };
    try {
      me = await telegram.getMe();
    } catch (err) {
      fail(
        `連不上 Telegram，或權杖不正確：${messageOf(err)}\n` +
          '請確認網路，以及設定檔的 telegramToken 是 BotFather 給的完整權杖。權杖若外流過，請到 BotFather 用 /revoke 換一組新的。',
      );
    }
    const name = me.username.replace(/[^A-Za-z0-9_]/g, '');
    console.log(`設定正確：機器人 @${name}，ffmpeg 在 ${tools.ffmpeg}。`);
    console.log(who);
    return;
  }

  const store = createStore({ secrets: [cfg.telegramToken, cfg.anthropicApiKey] });
  const deps = {
    cfg,
    telegram,
    frames: createFrameExtractor({ ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe }),
    analyst: createAnalyst(cfg),
    store,
    catalog,
    now: () => new Date(),
  };

  const stopper = new AbortController();
  const stop = (signal: string) => {
    if (stopper.signal.aborted) process.exit(1); // a second Ctrl+C: stop now
    store.log(`收到 ${signal}，停止中`);
    stopper.abort();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  store.log(`機器人啟動。${who}`);
  await runLoop(deps, stopper.signal);
  store.log('機器人已停止');
  process.exit(0); // an analysis still running at shutdown is abandoned (its work dir is already removed)
}

main().then(
  () => process.exit(0),
  (err: unknown) => fail(err instanceof StartupError ? err.message : `機器人無法啟動：${messageOf(err)}`),
);
