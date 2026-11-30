import Anthropic, { AnthropicError, APIError } from '@anthropic-ai/sdk';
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

/** Claude's answer could not be used: refused, cut off, unparseable, or outside the size bounds. */
export class AnalysisFormatError extends Error {
  constructor(reason: string) {
    super(`Claude 的回覆無法使用：${reason}`);
    this.name = 'AnalysisFormatError';
  }
}

/**
 * The answer's schema. Structured outputs do not accept `maxLength`/`maxItems`; the SDK moves them
 * into the schema description (so the model sees them) and enforces them when parsing. They are
 * enforced here again after parsing, so the bounds hold whatever the SDK does.
 */
export const RawAnalysisSchema = z.object({
  notClimbing: z.boolean(),
  title: z.string().max(60),
  summary: z.string().max(1200),
  targets: z.array(z.object({ key: z.string().max(80), value: z.number() })).max(150),
  priorities: z.array(z.object({ key: z.string().max(80), reason: z.string().max(200) })).max(5),
  confidence: z.enum(['high', 'medium', 'low']),
  confidenceReason: z.string().max(200),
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
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Models for which the claude-api skill says to opt into server-side refusal fallbacks by default. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const UNUSABLE_STOPS = new Set(['refusal', 'max_tokens', 'model_context_window_exceeded']);
const OUTPUT_FORMAT = betaZodOutputFormat(RawAnalysisSchema);

const isJpeg = (b: unknown): b is Buffer => Buffer.isBuffer(b) && b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Tokens billed for this response: every attempt when a fallback ran, else the top-level usage. */
function usageOf(u: UsageLike): { input: number; output: number } {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  if (Array.isArray(u.iterations) && u.iterations.length > 0) {
    return u.iterations.reduce((a, it) => ({ input: a.input + n(it.input_tokens), output: a.output + n(it.output_tokens) }), {
      input: 0,
      output: 0,
    });
  }
  return { input: n(u.input_tokens), output: n(u.output_tokens) };
}

function sdkClient(apiKey: string): AnalystClient {
  // Explicit key, no auth token, fixed host: env vars (ANTHROPIC_AUTH_TOKEN, ANTHROPIC_BASE_URL)
  // can neither add a credential nor send the key and the owner's frames somewhere else.
  const sdk = new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com' });
  return { parse: (params) => sdk.beta.messages.parse(params) };
}

/**
 * The Claude adapter. One `messages.parse` call with structured output (frames as
 * `t=<s>s` + JPEG pairs in time order, then the instruction); a refusal, a cut-off answer, a
 * missing or out-of-bounds parse is an `AnalysisFormatError` and is retried once. HTTP errors
 * (429/5xx are already retried by the SDK) propagate unchanged.
 */
export function createAnalyst(cfg: Pick<BotConfig, 'anthropicApiKey' | 'model' | 'effort'>, client?: AnalystClient): Analyst {
  const api = client ?? sdkClient(cfg.anthropicApiKey);

  async function once(params: ParseParams): Promise<{ raw: RawAnalysis; usage: { input: number; output: number } }> {
    let res: ParsedResponse;
    try {
      res = await api.parse(params);
    } catch (err) {
      // A non-HTTP SDK error from parse() is the structured-output parser rejecting the text.
      if (err instanceof AnthropicError && !(err instanceof APIError)) throw new AnalysisFormatError('格式不符');
      throw err;
    }
    const usage = usageOf(res.usage);
    if (res.stop_reason !== null && UNUSABLE_STOPS.has(res.stop_reason)) {
      throw Object.assign(new AnalysisFormatError(res.stop_reason === 'refusal' ? '模型拒絕回答' : '回覆被截斷'), { usage });
    }
    const checked = RawAnalysisSchema.safeParse(res.parsed_output);
    if (res.parsed_output === null || !checked.success) {
      throw Object.assign(new AnalysisFormatError(res.parsed_output === null ? '沒有結構化結果' : '超出大小限制'), { usage });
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
        ...(FALLBACK_MODELS.has(cfg.model) ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
      };

      let spent = { input: 0, output: 0 };
      for (let attempt = 0; ; attempt += 1) {
        try {
          const r = await once(params);
          return { raw: r.raw, usage: { input: spent.input + r.usage.input, output: spent.output + r.usage.output } };
        } catch (err) {
          if (!(err instanceof AnalysisFormatError) || attempt >= 1) throw err;
          const u = (err as { usage?: { input: number; output: number } }).usage;
          if (u) spent = { input: spent.input + u.input, output: spent.output + u.output };
        }
      }
    },
  };
}
