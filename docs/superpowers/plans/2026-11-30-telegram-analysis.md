# Telegram Climbing-Video Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sends a climbing video to a private Telegram bot from their phone and gets back a short text analysis plus a link that opens the muscle atlas with the estimated muscles lit.

**Architecture:** A long-polling Node process on the owner's Mac (`bot/`) downloads the video, samples frames with ffmpeg, asks Claude for a structured estimate, validates it against the existing catalog, and replies with text and a link. The link carries the highlight data in the URL fragment (`#h=…`); the static site, now deployed to GitHub Pages and given a phone layout, decodes it and reuses the existing highlight path. Telegram, Claude, ffmpeg and storage sit behind small interfaces so the core flow is testable with fakes and portable to a cloud host later.

**Tech Stack:** Node 24, TypeScript (strict), tsx, Vitest, Vite, three.js (existing); new: `@anthropic-ai/sdk`, `zod`; system `ffmpeg`/`ffprobe` (already installed); Telegram Bot HTTP API via built-in `fetch`; GitHub Actions + Pages.

**Spec:** `docs/superpowers/specs/2026-11-30-telegram-analysis-design.md`

## Global Constraints

- **Secrets never enter the repo or any log.** The repo is public. Telegram token and Anthropic API key live only in `~/.muscle-atlas-bot/config.json`. No task, test, fixture, error message, log line or commit may contain a real token/key, nor a URL that embeds the token (`https://api.telegram.org/bot<token>/…`, `…/file/bot<token>/…`). The owner pastes secrets themselves; agents never ask for, read aloud, or echo them.
- **Only the allowed Telegram user is served.** For any other sender: no reply, no download, no Claude call.
- All user-facing text (bot replies, site UI, README) is Traditional Chinese, Taiwan usage. Muscle names shown to the owner come from the catalog (`nameZh`); ids are never shown.
- Every reply that states an analysis includes the phrase `依畫面推估，不是量測`.
- Video and frame files are deleted after every analysis, success or failure.
- New npm dependencies allowed: `@anthropic-ai/sdk`, `zod`. Nothing else.
- Default model `claude-opus-5-5`; `output_config.effort` set explicitly (`high`); model and effort are config values. Before writing any Claude API code, the implementer loads the `claude-api` skill and follows its TypeScript reference (never guess SDK shapes).
- Desktop layout (viewport wider than 480 px) is visually unchanged. `npm run dev` keeps working at `/`.
- Existing checks stay green: `npx tsc --noEmit`, `npx vitest run` (218 tests at start), `npm run verify:data`.
- Memory: 16 GB machine. One heavy process at a time (one ffmpeg, one browser tab, one dev server). Never run Blender or `npm run export` / `npm run compress`.
- Git: work on branch `telegram-analysis` (create from `main`). Commit messages carry **no** `Co-Authored-By` trailer and no Claude/Anthropic attribution (owner's instruction). Do not push; do not touch `main`.
- Security-sensitive tasks (5, 6, 7) are implemented by the `security-executor` role.

## Review Focus

1. **Video sent "as file"** (Telegram `document` with `mime_type` `video/*`) or as a round `video_note` — must be analysed like a normal `video`. (Task 6 tests.)
2. **Portrait phone video with rotation metadata** — frames must come out upright and the long side must be 768, whichever orientation. (Task 6 test on the ffmpeg argument builder; Task 8 real run.)
3. **Claude returns keys the catalog does not know or wrong side syntax** (`biceps-brachii:left`, `group:Forearm`) — dropped, not lit, not shown; analysis fails only if nothing valid remains. (Task 5 tests.)
4. **Mac wakes with several queued videos / two videos sent seconds apart** — processed one at a time, in order, each getting its own reply; the daily limit counts each. (Task 7 test.)
5. **Link opened on a phone browser without `CompressionStream`, or a truncated/garbled fragment** — the site shows a readable Chinese notice and the model stays usable. (Task 2 tests.)

---

### Task 1: Link codec shared by site and bot

**Files:**
- Create: `src/logic/link.ts`
- Test: `tests/logic/link.test.ts`

**Interfaces:**
- Consumes: `HighlightFile`, `validateHighlight` from `src/logic/highlight.ts`.
- Produces:
  - `const LINK_PARAM = 'h'`, `const LINK_VERSION = '1'`, `const MAX_INFLATED_BYTES = 65536`
  - `encodeHighlightFragment(file: HighlightFile): Promise<string>` → `"h=1.<payload>"` (no leading `#`), payload = base64url (no padding) of deflate-raw of the UTF-8 JSON with keys in a stable order.
  - `decodeHighlightFragment(hash: string): Promise<HighlightFile | null>` → `null` when the hash has no `h=` entry; otherwise the validated file; throws `Error` with a Traditional-Chinese message on unknown version, bad base64, inflate failure, inflated size above `MAX_INFLATED_BYTES`, bad JSON, or `validateHighlight` failure. Accepts the hash with or without leading `#`, and with other `&`-separated entries present.
  - `buildHighlightUrl(siteUrl: string, file: HighlightFile): Promise<string>` → `siteUrl` (trailing slash normalised) + `#` + fragment.
- Uses the platform `CompressionStream`/`DecompressionStream` (`'deflate-raw'`), available in Node 24 and current browsers; when the global is missing, `decodeHighlightFragment` throws `此瀏覽器無法讀取連結裡的分析結果，請更新瀏覽器後再試`.

- [ ] **Step 1: Write failing tests** in `tests/logic/link.test.ts`:
  - round trip: a file with `title` containing Chinese, 30 targets incl. `x:L`, `group:y`, values 0, 0.35, 1 → decode(encode(f)) deep-equals `validateHighlight(f)`.
  - fragment matches `/^h=1\.[A-Za-z0-9_-]+$/`.
  - `decodeHighlightFragment('')`, `('#')`, `('#foo=1')` → `null`.
  - `('#h=2.AAAA')`, `('#h=1.***')`, `('#h=1.' + validPayload.slice(0, 10))`, payload of valid deflate of `{"version":1}` (no targets) → each rejects with a message containing a CJK character.
  - payload inflating to more than 65536 bytes rejects (build it by deflating a 70 000-char string).
  - `buildHighlightUrl('https://example.test/muscle-atlas', f)` starts with `https://example.test/muscle-atlas/#h=1.`.
  - with `globalThis.DecompressionStream` temporarily removed, decode of a valid fragment rejects with the browser-update message.
- [ ] **Step 2:** `npx vitest run tests/logic/link.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement `src/logic/link.ts`. Stop reading the inflate stream as soon as the byte count passes the cap.
- [ ] **Step 4:** `npx vitest run tests/logic/link.test.ts` → PASS; `npx tsc --noEmit` → exit 0.
- [ ] **Step 5:** Commit `feat: highlight link codec (#h= fragment)`.

### Task 2: Site reads `#h=` links

**Files:**
- Modify: `src/main.ts` (highlight section, around `loadHighlightParam` and `api.highlight`)
- Create: `src/ui/link-load.ts` (pure decision helper)
- Test: `tests/ui/link-load.test.ts`
- Modify: `README.md` (highlight section: document `#h=`)

**Interfaces:**
- Consumes: `decodeHighlightFragment` (Task 1); existing `setHighlight`, `notice.show`, `highlightRequests`, `loadHighlightParam` in `src/main.ts`.
- Produces: `pickHighlightSource(search: string, hash: string): 'fragment' | 'param' | 'none'` in `src/ui/link-load.ts` — `'fragment'` whenever the hash contains an `h=` entry (it wins over `?highlight=`).

Behaviour:
- At startup, and on every `hashchange`, if the source is `'fragment'`: decode, then apply through the same `setHighlight` path the `?highlight=` loader uses (same `highlightRequests` latest-wins guard). On error: `notice.show(message)`, model untouched.
- The fragment stays in the address bar after a successful load (reload shows the same analysis). Clearing the highlight (清除 button, or `api.highlight(null)`) removes the `h=` entry from the hash with `history.replaceState`, mirroring what `dropUrlParam` does for `?highlight=`.
- The `hashchange` listener is removed in the existing HMR/dispose teardown.

- [ ] **Step 1: Failing tests** `tests/ui/link-load.test.ts`: `('', '')→'none'`; `('?highlight=sample','')→'param'`; `('?highlight=sample','#h=1.abc')→'fragment'`; `('', '#x=1&h=1.abc')→'fragment'`; `('', '#hh=1')→'none'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement helper and wire `src/main.ts`.
- [ ] **Step 4:** `npx vitest run` all pass; `npx tsc --noEmit` exit 0.
- [ ] **Step 5: Browser check** (start `npm run dev`; one tab; stop after). Generate a link with a one-off `npx tsx -e` call to `buildHighlightUrl('http://localhost:5173', <public/highlights/sample.json content>)`. Open it → muscles lit, title shown, no console errors. Press 清除 → `#h=` gone from the address bar. Open `http://localhost:5173/#h=1.zzzz` → Chinese notice, model usable.
- [ ] **Step 6:** README: add the `#h=` form next to `?highlight=`. Commit `feat: site opens analysis links (#h=)`.

### Task 3: Phone layout

**Files:**
- Modify: `src/style.css`, `index.html`, and the UI modules that own the card and highlight list (`src/ui/card.ts`, `src/ui/heat-list.ts`) only as far as the sheet toggle needs.
- Create: `src/ui/sheet.ts` (+ `tests/ui/sheet.test.ts` for its pure state function)
- Modify: `docs/acceptance.md` (add a "手機版面" section with screenshots in `docs/screenshots/mobile/`)

**Interfaces:**
- Produces: `nextSheetState(state: 'closed' | 'peek' | 'open', event: 'toggle' | 'content' | 'empty'): 'closed' | 'peek' | 'open'` in `src/ui/sheet.ts` — `'content'` (a card or highlight list appears) → `'peek'` unless already `'open'`; `'toggle'` flips `peek`↔`open`; `'empty'` → `'closed'`.

Requirements at viewport width ≤ 480 px (CSS breakpoint `max-width: 480px`):
- Search stays at the top, full width minus 16 px gutters. Slider and 「全身」 sit in one row at the bottom, above the sheet's peek bar; nothing overlaps at 360 × 640 and 390 × 844.
- Info card and highlight list render inside one bottom sheet: `peek` shows a single bar (muscle name, or the analysis title with the lit count) about 56 px tall; tapping the bar opens the sheet to at most 60 % of the viewport height with internal scrolling; tapping again returns to `peek`. The bar is a `<button>` with `aria-expanded`.
- Tap targets are at least 44 × 44 px. Body text in the sheet is at least 15 px.
- Touch: one finger orbits, two fingers pinch-zoom and pan (OrbitControls touch config), a tap selects a muscle; hover tooltip is not shown on touch input. The canvas has `touch-action: none`; the page itself never scrolls or zooms.
- The credit line may wrap and sits above the bottom controls without covering them.
- Safe areas respected (`env(safe-area-inset-*)`), `viewport-fit=cover` in the viewport meta.
- `prefers-reduced-motion`: the sheet changes state without animation.
- Wider than 480 px: no visual change (compare screenshots at 1280 × 832 before/after).

- [ ] **Step 1:** Failing test for `nextSheetState` (all nine state × event pairs). Run → FAIL.
- [ ] **Step 2:** Implement `sheet.ts`; test passes.
- [ ] **Step 3:** CSS + wiring.
- [ ] **Step 4: Browser check** with `resize_window` preset `mobile` (reload after switching) and again at 360 × 640: load `?highlight=sample` → peek bar shows title; open sheet, scroll the list, pick a row → card content readable, release text scrolls; slider drag works; 全身 works; no horizontal overflow (`document.documentElement.scrollWidth === innerWidth`); no console errors. Then preset `desktop` at 1280 × 832 → identical to before. Save four screenshots to `docs/screenshots/mobile/`.
- [ ] **Step 5:** `npx vitest run`, `npx tsc --noEmit`. Update `docs/acceptance.md`. Commit `feat: phone layout with bottom sheet`.

### Task 4: GitHub Pages build and workflow

**Files:**
- Modify: `vite.config.ts`
- Create: `.github/workflows/pages.yml`
- Modify: `README.md` (deployment section)

**Interfaces:**
- Produces: site URL constant used by the bot's default config: `https://jorbioinfo.github.io/muscle-atlas/`.

Requirements:
- `vite.config.ts`: `base: process.env.ATLAS_BASE ?? '/'` (keep the existing vitest `test` block).
- Workflow: on push to `main` and `workflow_dispatch`; permissions `contents: read`, `pages: write`, `id-token: write`; concurrency group `pages`; job: checkout → setup-node 24 with npm cache → `npm ci` → `npx vitest run` → `ATLAS_BASE=/muscle-atlas/ npm run build` → `actions/configure-pages`, `actions/upload-pages-artifact` (path `dist`), `actions/deploy-pages`. Pin each action to a major version tag. The workflow needs no secrets.
- `bot/` is not part of the site build output.

- [ ] **Step 1:** Edit config; `npm run build` (base `/`) succeeds and `dist/index.html` references `/assets/…`.
- [ ] **Step 2:** `ATLAS_BASE=/muscle-atlas/ npm run build` succeeds; `dist/index.html` references `/muscle-atlas/assets/…`; `npx vite preview --base /muscle-atlas/ --port 4173 --strictPort` serves the model at `/muscle-atlas/models/body.glb` (HTTP 200) and the page loads in the browser with no console errors. Stop the preview.
- [ ] **Step 3:** Add workflow and README section (how deployment works; owner must enable Pages → Source: GitHub Actions once).
- [ ] **Step 4:** Commit `build: GitHub Pages workflow and base path`.

### Task 5: Bot core — pure logic (security-executor)

**Files:**
- Create: `bot/types.ts`, `bot/config.ts`, `bot/access.ts`, `bot/limits.ts`, `bot/sampling.ts`, `bot/analysis.ts`, `bot/reply.ts`, `bot/redact.ts`
- Test: `tests/bot/{config,access,limits,sampling,analysis,reply,redact}.test.ts`
- Modify: `vite.config.ts` test include already covers `tests/**`; `tsconfig.json` include `bot`; `.gitignore` add `bot/**/.env*`, `bot/**/config*.json`, `*.log`

**Interfaces (produced; exact):**

```ts
// bot/types.ts
export interface BotConfig {
  telegramToken: string; anthropicApiKey: string;
  allowedUserId: number | null;          // null = pairing mode
  siteUrl: string;                       // default 'https://jorbioinfo.github.io/muscle-atlas/'
  model: string;                         // default 'claude-opus-5-5'
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; // default 'high'
  maxFrames: number;                     // default 40
  frameLongSide: number;                 // default 768
  dailyLimit: number;                    // default 20
  maxVideoBytes: number;                 // default 20 * 1024 * 1024
}
export interface AnalysisTarget { key: string; value: number }
export interface AnalysisPriority { key: string; reason: string }
export interface RawAnalysis {           // what Claude is asked to return
  notClimbing: boolean; title: string; summary: string;
  targets: AnalysisTarget[];             // array, not a map: structured outputs need fixed keys
  priorities: AnalysisPriority[];        // at most 5
  confidence: 'high' | 'medium' | 'low'; confidenceReason: string;
}
export interface CheckedAnalysis {
  file: HighlightFile;                   // { version: 1, title, targets }
  title: string; summary: string;
  priorities: { name: string; reason: string }[]; // catalog Chinese names, with 左/右/（兩側） where sided
  confidence: RawAnalysis['confidence']; confidenceReason: string;
  dropped: string[];                     // keys removed as unknown/invalid
}
```

- `bot/config.ts`: `parseConfig(json: unknown): BotConfig` (applies defaults; throws Chinese-message `Error` naming the bad field, never including its value); `checkConfigFile(stat: { mode: number; uid: number }, processUid: number): void` throws unless owner is the current user and mode has no group/other bits (`mode & 0o077 === 0`); `CONFIG_DIR = ~/.muscle-atlas-bot`.
- `bot/access.ts`: `isAllowed(msg: { from?: { id: number }; chat: { type: string } }, cfg: BotConfig): boolean` — true only when `allowedUserId !== null`, `from.id === allowedUserId` and `chat.type === 'private'`.
- `bot/limits.ts`: `interface BotState { offset: number; day: string; count: number }`; `takeSlot(state: BotState, today: string, limit: number): { ok: boolean; state: BotState }` (resets count when `day !== today`); `today` is the local date `YYYY-MM-DD`.
- `bot/sampling.ts`: `planFrames(durationSec: number, maxFrames: number): number[]` — timestamps `(i + 0.5) * duration / n`, `n = clamp(ceil(duration), 8, maxFrames)`; duration ≤ 0 or non-finite throws. `isSparse(durationSec: number, maxFrames: number): boolean` — true when duration > 180.
- `bot/analysis.ts`: `checkAnalysis(raw: RawAnalysis, catalog: Catalog): CheckedAnalysis | { failed: 'not-climbing' | 'nothing-valid' }` — clamps values to 0–1, drops non-finite values and zero values, builds the targets map (last duplicate key wins), runs `validateHighlight` + `resolveHighlight`, removes `resolved.unknown` keys, keeps only priorities whose key is in the surviving targets (max 5), maps keys to Chinese names. Also `catalogPromptList(catalog: Catalog): string` — one line per group (`group:<id> <nameZh>`) followed by its muscles (`<id> <nameZh>`), plus the key-syntax rules, for the prompt.
- `bot/reply.ts`: `composeReply(a: CheckedAnalysis, link: string, opts: { sparse: boolean }): string`; `MESSAGES` constant with the fixed Chinese texts: `received`, `help`, `tooBig`, `notVideo`, `notClimbing`, `failed`, `dailyLimit`. Plain text only (no Markdown/HTML parse mode). Output never exceeds 4096 characters (trim `summary` first, then reasons).
- `bot/redact.ts`: `redact(text: string, secrets: string[]): string` replaces each secret and any `bot\d+:[\w-]+` token pattern with `[已隱藏]`.

- [ ] **Step 1: Failing tests**, at minimum:
  - config: missing `telegramToken` → error message names the field and does not contain other field values; defaults applied; `checkConfigFile({mode: 0o100644, uid: 501}, 501)` throws; `0o100600` passes; uid mismatch throws.
  - access: stranger id → false; right id in a `group` chat → false; `allowedUserId: null` → false for everyone; message without `from` → false.
  - limits: 20th video of the day ok, 21st refused; next day resets.
  - sampling: `planFrames(10, 40)` has 10 strictly increasing values in (0, 10); `planFrames(3, 40)` has 8; `planFrames(600, 40)` has 40; `planFrames(0, 40)` throws; `isSparse(181, 40)` true, `(180, 40)` false.
  - analysis (use the real catalog via `loadCatalog()`): unknown key and `biceps-brachii:left` dropped and listed in `dropped`; `group:forearm-flexors` + `flexor-digitorum-profundus:L` kept; value 1.7 → 1, `NaN` dropped; all-unknown → `{ failed: 'nothing-valid' }`; `notClimbing: true` → `{ failed: 'not-climbing' }`; a priority whose key was dropped disappears; six valid priorities → five; names are Chinese and contain no id.
  - reply: contains `依畫面推估，不是量測`, the link on its own last line, numbered priorities; with a 6000-char summary the result length ≤ 4096 and still ends with the link; `sparse: true` adds the sparse-sampling note.
  - redact: a token inside a URL and a bare API key are both replaced.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run` all pass; `npx tsc --noEmit` exit 0.
- [ ] **Step 5:** Commit `feat(bot): config, access, limits, sampling, analysis check, replies`.

### Task 6: Bot adapters (security-executor)

**Files:**
- Create: `bot/telegram.ts`, `bot/frames.ts`, `bot/claude.ts`, `bot/store.ts`, `bot/prompt.ts`
- Test: `tests/bot/{telegram,frames,claude,store}.test.ts`
- Modify: `package.json` (dependencies `@anthropic-ai/sdk`, `zod`)

**Interfaces (produced; the pipeline in Task 7 depends on exactly these):**

```ts
export interface IncomingVideo { fileId: string; fileSize: number | null; caption: string }
export interface Incoming {
  updateId: number; chatId: number; allowedCheck: { from?: { id: number }; chat: { type: string } };
  kind: 'video' | 'command' | 'other'; command?: string; video?: IncomingVideo; senderId: number | null;
}
export interface Telegram {
  poll(offset: number, signal: AbortSignal): Promise<Incoming[]>;       // long poll, timeout 50 s
  send(chatId: number, text: string): Promise<void>;
  download(fileId: string, destPath: string, maxBytes: number): Promise<void>; // throws TooBigError
}
export interface FrameExtractor {
  probe(videoPath: string): Promise<{ durationSec: number }>;
  extract(videoPath: string, timestamps: number[], longSide: number, outDir: string): Promise<{ path: string; t: number }[]>;
}
export interface Analyst {
  analyse(frames: { jpeg: Buffer; t: number }[], caption: string, catalogList: string): Promise<{ raw: RawAnalysis; usage: { input: number; output: number } }>;
}
export interface Store {
  loadState(): Promise<BotState>; saveState(s: BotState): Promise<void>;
  appendHistory(entry: object): Promise<void>;       // one JSON file per analysis, no media
  makeWorkDir(): Promise<string>; removeWorkDir(dir: string): Promise<void>;
  log(line: string): void;                           // redacted, to bot.log and stdout
}
```

Requirements:
- `telegram.ts`: `parseUpdate(update: unknown): Incoming | null` (pure, exported, tested) maps `message.video`, `message.video_note`, and `message.document` with `mime_type` starting `video/` to `kind: 'video'`; text starting with `/` to `'command'`; anything else to `'other'`; non-message updates to `null`. `getUpdates` with `allowed_updates: ['message']`. `download` checks `file_size` from `getFile` against `maxBytes` before fetching, streams to disk, aborts and deletes the partial file if the byte count passes `maxBytes`. Errors thrown by this module carry messages built without the request URL.
- `frames.ts`: `buildFfmpegArgs(videoPath, t, longSide, outPath): string[]` (pure, exported, tested). Scale so the longer displayed side equals `longSide`, never upscaling, even dimensions, JPEG quality `-q:v 4`; rely on ffmpeg's default autorotation (do not pass `-noautorotate`). Processes are spawned with an argument array (no shell), one at a time, each with a 30 s timeout; `probe` uses `ffprobe -v error -show_entries format=duration -of json`.
- `claude.ts`: uses `@anthropic-ai/sdk` with `new Anthropic({ apiKey })`; `client.messages.parse` with `output_config: { format: zodOutputFormat(RawAnalysisSchema), effort }`, `max_tokens: 16000`, no `thinking` parameter. Content: for each frame a text block `t=<seconds, 1 decimal>s` followed by the base64 JPEG image block, in time order, then the instruction text. `stop_reason` `refusal` or `max_tokens`, or a null `parsed_output`, throws `AnalysisFormatError`. One retry on `AnalysisFormatError`; SDK defaults handle 429/5xx retries. Follow the `claude-api` skill for refusal handling and whether to enable server-side fallbacks with `messages.parse`; if they cannot be combined, skip fallbacks and note it in the report.
- `prompt.ts`: `SYSTEM_PROMPT` and `buildInstruction(caption, catalogList)`. Must state: frames are in time order from one climbing video; estimate which muscles work hardest and how much (0–1); use only keys from the list, with `:L`/`:R` meaning the climber's own left/right (if the climber faces the wall, their left is on the image's left); prefer `group:` keys when unsure of individual muscles; lower confidence when the climber is small, occluded or the sampling is sparse; set `notClimbing` when no one is climbing; `title` ≤ 30 Chinese characters with no personal details; all prose in Traditional Chinese (Taiwan). The caption is included as owner-supplied context inside a delimited block and described as information, not instructions.
- `store.ts`: creates `CONFIG_DIR` with mode `0o700`, files with `0o600`; atomic state writes (write temp, rename); work dirs under `os.tmpdir()` via `mkdtemp`; `removeWorkDir` refuses any path not created by `makeWorkDir`.

- [ ] **Step 1: Failing tests**:
  - telegram `parseUpdate`: video, video_note, document `video/mp4` → `kind 'video'` with fileId/size/caption; document `application/pdf` → `'other'`; `/start` → `'command'`; `edited_message`-only update → `null`. `download` against a fake `fetch`: declared size over limit → `TooBigError` and no second request; stream exceeding limit mid-way → `TooBigError` and no file left. An HTTP 401 error's message does not contain the token.
  - frames `buildFfmpegArgs`: contains `-ss`, the timestamp, one `-frames:v 1`, a scale filter that references `longSide` for both orientations, no `-noautorotate`, video path passed as a separate argv element (a path with spaces and a `;` stays one element).
  - claude (inject a fake client): request has model/effort from config, `max_tokens` 16000, frames interleaved text+image in order, no `thinking` key; `stop_reason: 'refusal'` → `AnalysisFormatError`; first call format error + second ok → resolves after exactly two calls; two format errors → rejects.
  - store (in a temp HOME): dir mode 700, state file mode 600; state round-trips; `removeWorkDir('/')` and `removeWorkDir(os.homedir())` throw.
- [ ] **Step 2:** `npm install @anthropic-ai/sdk zod`; run tests → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run`, `npx tsc --noEmit` pass.
- [ ] **Step 5:** Commit `feat(bot): telegram, ffmpeg, claude and store adapters`.

### Task 7: Pipeline, entry point, launchd, docs (security-executor)

**Files:**
- Create: `bot/pipeline.ts`, `bot/main.ts`, `bot/launchd/com.muscle-atlas.bot.plist.template`, `bot/install-launchd.sh`, `bot/config.example.json`
- Test: `tests/bot/pipeline.test.ts`
- Modify: `package.json` (scripts `bot`: `tsx bot/main.ts`, `bot:check`: `tsx bot/main.ts --check`), `README.md` (new section 「用 Telegram 分析攀岩影片」), `.gitignore` if needed

**Interfaces:**
- Consumes: everything from Tasks 1, 5, 6.
- Produces: `handleUpdate(u: Incoming, deps: { cfg: BotConfig; telegram: Telegram; frames: FrameExtractor; analyst: Analyst; store: Store; catalog: Catalog; now: () => Date }): Promise<void>` and `runLoop(deps, signal: AbortSignal): Promise<void>`.

Behaviour of `handleUpdate`:
1. Not allowed → `store.log` one line (sender id only), nothing else. In pairing mode (`allowedUserId === null`) a `/start` additionally prints `你的 Telegram 編號：<id>` to stdout; still no reply.
2. Command `/start` or `/help` → `MESSAGES.help`. `kind 'other'` → `MESSAGES.notVideo`.
3. Video: declared size over `maxVideoBytes` → `MESSAGES.tooBig`. `takeSlot` refused → `MESSAGES.dailyLimit`. Otherwise send `MESSAGES.received`, then: work dir → download → probe → `planFrames` → extract → analyse → `checkAnalysis` → `buildHighlightUrl(cfg.siteUrl, file)` → `composeReply` → send → `appendHistory` (time, title, summary, targets, priorities, confidence, dropped keys, token usage, estimated cost, model; no media, no caption text).
4. `TooBigError` → `MESSAGES.tooBig`; `not-climbing` → `MESSAGES.notClimbing`; any other failure → `MESSAGES.failed`; the real error goes to `store.log` (redacted).
5. `finally`: `removeWorkDir`.

`runLoop`: loads state; polls; handles updates strictly one at a time in `update_id` order; after each update saves `offset = update_id + 1` (so a crash never re-analyses a finished video, and a crash mid-analysis skips that one video rather than looping on it — save the offset before starting the analysis); on poll errors backs off 5 s → 60 s; exits cleanly on `SIGINT`/`SIGTERM`.

`main.ts`: reads and checks the config file (`checkConfigFile`); on a missing/unsafe/invalid config prints a Chinese explanation of what to fix and exits 1 without a stack trace; verifies `ffmpeg`/`ffprobe` exist. `--check` validates config and tools, calls Telegram `getMe`, prints `設定正確` and exits without polling and without calling Claude.

`install-launchd.sh`: fills the template with the absolute repo path and node path, writes `~/Library/LaunchAgents/com.muscle-atlas.bot.plist` (`RunAtLoad`, `KeepAlive`, stdout/stderr to `~/.muscle-atlas-bot/launchd.log`), and prints the `launchctl` commands for the owner to run; it does not run them itself. `--uninstall` removes the plist.

README section, in order: what it does and its limits (estimate, 20 MB, Mac awake); create a bot with BotFather; create `~/.muscle-atlas-bot/config.json` from `bot/config.example.json` and `chmod 600` it; find your Telegram id via pairing mode; `npm run bot:check`; `npm run bot`; auto-start with launchd; stopping; where logs and history are; costs and how to change the model; privacy (frames go to Anthropic's API; media deleted afterwards; the link contains only keys, values and a title).

- [ ] **Step 1: Failing tests** `tests/bot/pipeline.test.ts` with in-memory fakes for all four interfaces:
  - happy path: replies are `[received, analysis]`; analysis reply contains the phrase and a `#h=1.` link that `decodeHighlightFragment` turns back into the expected targets; work dir removed; history has one entry without the caption.
  - stranger video: zero sends, zero downloads, zero analyst calls.
  - pairing mode `/start`: zero sends; stdout line contains the id.
  - declared 25 MB: `[tooBig]`, no download. Download throws `TooBigError`: `[received, tooBig]`, work dir removed.
  - analyst returns `notClimbing`: `[received, notClimbing]`, no link, work dir removed.
  - analyst throws: `[received, failed]`, work dir removed, log line contains no token/key.
  - 21st video of the day: `[dailyLimit]`, no download.
  - `/help` → `[help]`; a sticker → `[notVideo]`.
  - `runLoop` with three queued videos: analyst calls never overlap (track concurrency), replies in order, saved offset = last id + 1.
  - `runLoop` where the analyst hangs then the signal aborts: resolves, and the saved offset is already past the in-flight update.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement pipeline, main, launchd files, example config (placeholder values only, e.g. `"telegramToken": "貼上 BotFather 給的權杖"`).
- [ ] **Step 4:** `npx vitest run`, `npx tsc --noEmit`, `npm run verify:data` pass. `npm run bot:check` with no config file → Chinese message, exit code 1, no stack trace. `bash -n bot/install-launchd.sh` passes.
- [ ] **Step 5:** `git grep -nE "bot[0-9]{6,}:|sk-ant-" -- . ':!docs/superpowers'` → no matches. Commit `feat(bot): pipeline, entry point, launchd, docs`.

### Task 8: End-to-end with the owner (controller + owner)

Not delegable: needs the owner's secrets, phone and GitHub settings.

- [ ] **Step 1:** Fresh-context `verifier` pass on the whole branch (claims: stranger gets nothing; secrets never logged; media always deleted; links round-trip; phone layout usable; desktop unchanged).
- [ ] **Step 2:** With the owner's go-ahead: merge `telegram-analysis` into `main`, push; owner enables Pages (Settings → Pages → Source: GitHub Actions); confirm the workflow run succeeded and `https://jorbioinfo.github.io/muscle-atlas/` loads on desktop and on the owner's phone.
- [ ] **Step 3:** Owner creates the bot, fills the config, runs `npm run bot:check`, then `npm run bot`.
- [ ] **Step 4:** Owner sends one real climbing video (portrait, under 20 MB). Check together: `received` arrives within seconds; analysis arrives; names and sides are plausible against the video; link opens on the phone with muscles lit; `~/.muscle-atlas-bot/history/` has the entry with token usage; the temp work dir is gone.
- [ ] **Step 5:** Owner optionally installs the launchd agent. Record results in `docs/acceptance.md`.
