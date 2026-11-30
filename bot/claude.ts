import Anthropic, { AnthropicError, APIError, type ClientOptions } from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { SYSTEM_PROMPT, buildInstruction } from './prompt.ts';
import type { BotConfig, RawAnalysis } from './types.ts';

export interface Analyst {
  analyse(
    frames: { jpeg: Buffer; t: number }[],
    caption: string,
    catalogList: string,
  ): Promise<{ raw: RawAnalysis; usage: { input: number; output: number } }>;
}

type Usage = { input: number; output: number };

/**
 * Claude's answer could not be used: refused, cut off, unparseable, or outside the size bounds.
 * `usage` is the billed tokens known so far (both attempts on the final error); `null` when no
 * response with usage was seen.
 */
export class AnalysisFormatError extends Error {
  usage: Usage | null;
  constructor(reason: string, usage: Usage | null = null) {
    super(`Claude 的回覆無法使用：${reason}`);
    this.name = 'AnalysisFormatError';
    this.usage = usage;
  }
}

/**
 * The answer's schema. Structured outputs do not accept `maxLength`/`maxItems`; the SDK moves them
 * into the schema description and enforces them only when parsing, so the model's output grammar
 * does not hold it to them. Breaking one is a format error: a paid retry, maybe a failed analysis.
 * So these are anti-DoS bounds only, far above what a normal answer needs; the owner-facing limits
 * (title 60, 5 priorities, short reasons) are applied by `checkAnalysis`, which trims instead of
 * failing. They are enforced here again after parsing, so the bounds hold whatever the SDK does.
 */
export const RawAnalysisSchema = z.object({
  notClimbing: z.boolean(),
  title: z.string().max(400),
  summary: z.string().max(4000),
  targets: z.array(z.object({ key: z.string().max(200), value: z.number() })).max(300),
  priorities: z.array(z.object({ key: z.string().max(200), reason: z.string().max(1000) })).max(20),
  confidence: z.enum(['high', 'medium', 'low']),
  confidenceReason: z.string().max(1000),
}) satisfies z.ZodType<RawAnalysis>;

type ParseParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  iterations?: readonly { input_tokens: number; output_tokens: number }[] | null;
}
/** What the analyst reads from a parsed response. */
export interface ParsedResponse {
  stop_reason: string | null;
  parsed_output: unknown;
  usage: UsageLike;
}
/** The one SDK call the analyst makes; injectable so tests never touch the network or need a key. */
export interface AnalystClient {
  parse(params: ParseParams): Promise<ParsedResponse>;
}

const MAX_TOKENS = 16000;
/**
 * Per HTTP attempt: the SDK's own non-streaming default, room for a slow but valid 16000-token
 * answer (the SDK retries a timeout, so too short a limit means two billed requests and a failure).
 * Worst case per analysis: 10 min × (1 + 1 SDK retry) × 2 format attempts = 40 min.
 */
export const ANALYST_TIMEOUT_MS = 10 * 60 * 1000;
/** SDK retries of 408/409/429/5xx and connection errors (SDK default is 2). */
export const ANALYST_MAX_RETRIES = 1;
const BASE_URL = 'https://api.anthropic.com';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Models for which the claude-api skill says to opt into server-side refusal fallbacks by default. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const UNUSABLE_STOPS = new Set(['refusal', 'max_tokens', 'model_context_window_exceeded']);
const OUTPUT_FORMAT = betaZodOutputFormat(RawAnalysisSchema);

const isJpeg = (b: unknown): b is Buffer => Buffer.isBuffer(b) && b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Tokens billed for this response: every attempt when a fallback ran, else the top-level usage. */
function usageOf(u: UsageLike): Usage {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  if (Array.isArray(u.iterations) && u.iterations.length > 0) {
    return u.iterations.reduce((a, it) => ({ input: a.input + n(it.input_tokens), output: a.output + n(it.output_tokens) }), {
      input: 0,
      output: 0,
    });
  }
  return { input: n(u.input_tokens), output: n(u.output_tokens) };
}

/**
 * Options for the real SDK client. Explicit key, no auth token, fixed host: env vars
 * (ANTHROPIC_AUTH_TOKEN, ANTHROPIC_BASE_URL) can neither add a credential nor send the key and the
 * owner's frames somewhere else. Explicit timeout and retries bound how long one video can block.
 */
export function anthropicClientOptions(apiKey: string): ClientOptions {
  return { apiKey, authToken: null, baseURL: BASE_URL, timeout: ANALYST_TIMEOUT_MS, maxRetries: ANALYST_MAX_RETRIES };
}

function sdkClient(apiKey: string): AnalystClient {
  const sdk = new Anthropic(anthropicClientOptions(apiKey));
  return { parse: (params) => sdk.beta.messages.parse(params) };
}

/**
 * The SDK's structured-output parser failing (invalid JSON or a zod violation). The SDK has no
 * typed class for it: it throws a plain `AnthropicError` whose message starts with this text
 * (lib/beta-parser, helpers/beta/zod in @anthropic-ai/sdk 1.14). Anything else propagates.
 */
const isParseFailure = (err: unknown): boolean =>
  err instanceof AnthropicError && !(err instanceof APIError) && err.message.startsWith('Failed to parse structured output');

/**
 * The Claude adapter. One `messages.parse` call with structured output (frames as
 * `t=<s>s` + JPEG pairs in time order, then the instruction); a refusal, a cut-off answer, a
 * missing or out-of-bounds parse is an `AnalysisFormatError` and is retried once. HTTP errors
 * (429/5xx already retried once by the SDK) and any other client error propagate unchanged.
 */
export function createAnalyst(cfg: Pick<BotConfig, 'anthropicApiKey' | 'model' | 'effort'>, client?: AnalystClient): Analyst {
  const api = client ?? sdkClient(cfg.anthropicApiKey);

  async function once(params: ParseParams): Promise<{ raw: RawAnalysis; usage: Usage }> {
    let res: ParsedResponse;
    try {
      res = await api.parse(params);
    } catch (err) {
      // The SDK parses inside the request promise and throws away the response, so the usage of
      // such an attempt cannot be obtained: it is billed but not counted here (usage null).
      if (isParseFailure(err)) throw new AnalysisFormatError('格式不符');
      throw err;
    }
    const usage = usageOf(res.usage);
    if (res.stop_reason !== null && UNUSABLE_STOPS.has(res.stop_reason)) {
      throw new AnalysisFormatError(res.stop_reason === 'refusal' ? '模型拒絕回答' : '回覆被截斷', usage);
    }
    const checked = RawAnalysisSchema.safeParse(res.parsed_output);
    if (res.parsed_output === null || !checked.success) {
      throw new AnalysisFormatError(res.parsed_output === null ? '沒有結構化結果' : '超出大小限制', usage);
    }
    return { raw: checked.data, usage };
  }

  return {
    async analyse(frames, caption, catalogList) {
      if (!Array.isArray(frames) || frames.length === 0) throw new Error('沒有可分析的畫面');
      for (const f of frames) {
        if (!isJpeg(f.jpeg) || typeof f.t !== 'number' || !Number.isFinite(f.t)) throw new Error('畫面資料不正確');
      }
      const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [];
      for (const f of [...frames].sort((a, b) => a.t - b.t)) {
        content.push({ type: 'text', text: `t=${f.t.toFixed(1)}s` });
        content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.jpeg.toString('base64') } });
      }
      content.push({ type: 'text', text: buildInstruction(caption, catalogList) });

      const params: ParseParams = {
        model: cfg.model,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content }],
        output_config: { format: OUTPUT_FORMAT, effort: cfg.effort },
        // Server-side refusal fallbacks are safe with structured output here only because this is
        // a NON-streaming call: the SDK's beta parser parses EVERY text block (and keeps the first
        // as parsed_output), and a non-streaming response omits the declined model's partial text,
        // so the only text block is the fallback model's complete answer. A streaming call keeps
        // the declined partial as an earlier text block, which would fail parsing (or win as
        // parsed_output) and break fallback-rescued answers: do not switch to streaming as is.
        ...(FALLBACK_MODELS.has(cfg.model) ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
      };

      let spent: Usage = { input: 0, output: 0 };
      let known = false;
      for (let attempt = 0; ; attempt += 1) {
        try {
          const r = await once(params);
          return { raw: r.raw, usage: { input: spent.input + r.usage.input, output: spent.output + r.usage.output } };
        } catch (err) {
          if (!(err instanceof AnalysisFormatError)) throw err;
          if (err.usage) {
            spent = { input: spent.input + err.usage.input, output: spent.output + err.usage.output };
            known = true;
          }
          if (attempt >= 1) {
            err.usage = known ? spent : null; // the final error reports both attempts
            throw err;
          }
        }
      }
    },
  };
}
