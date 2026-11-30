import { AnthropicError, RateLimitError } from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import {
  ANALYST_MAX_RETRIES,
  ANALYST_TIMEOUT_MS,
  AnalysisFormatError,
  RawAnalysisSchema,
  anthropicClientOptions,
  createAnalyst,
  type AnalystClient,
} from '../../bot/claude.ts';
import type { RawAnalysis } from '../../bot/types.ts';

const KEY = 'TEST' + '_API_KEY_NOT_REAL';
const cfg = { anthropicApiKey: KEY, model: 'claude-opus-5-5', effort: 'high' as const };

const JPEG = (n: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n]);

const good: RawAnalysis = {
  notClimbing: false,
  title: '右手側拉',
  summary: '前臂與背闊肌出力最多。',
  targets: [{ key: 'group:forearm', value: 0.8 }],
  priorities: [{ key: 'group:forearm', reason: '抓握' }],
  confidence: 'medium',
  confidenceReason: '人在畫面中偏小',
};

const ok = (parsed: unknown = good, extra: object = {}) => ({
  stop_reason: 'end_turn',
  parsed_output: parsed,
  usage: { input_tokens: 1000, output_tokens: 200, iterations: null },
  ...extra,
});

/** A fake client that returns (or throws) the given results in order and records each request. */
function fake(results: (object | Error)[]) {
  const requests: Record<string, unknown>[] = [];
  const client: AnalystClient = {
    parse: async (params) => {
      requests.push(params as unknown as Record<string, unknown>);
      const r = results[requests.length - 1];
      if (r === undefined) throw new Error('unexpected call');
      if (r instanceof Error) throw r;
      return r as Awaited<ReturnType<AnalystClient['parse']>>;
    },
  };
  return { client, requests };
}

const frames = [
  { jpeg: JPEG(2), t: 2.04 },
  { jpeg: JPEG(1), t: 0.5 },
];

describe('createAnalyst', () => {
  it('sends model, effort, max_tokens 16000, no thinking, frames as text+image in time order, then the instruction', async () => {
    const f = fake([ok()]);
    const res = await createAnalyst(cfg, f.client).analyse(frames, '第二次嘗試', 'LIST');
    expect(res.raw).toEqual(good);
    expect(res.usage).toEqual({ input: 1000, output: 200 });

    const req = f.requests[0] as {
      model: string;
      max_tokens: number;
      output_config: { effort: string; format: { type: string; schema: unknown } };
      messages: { role: string; content: { type: string; text?: string; source?: { media_type: string; data: string } }[] }[];
      system: string;
    };
    expect(f.requests).toHaveLength(1);
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.max_tokens).toBe(16000);
    expect(req.output_config.effort).toBe('high');
    expect(req.output_config.format.type).toBe('json_schema');
    expect('thinking' in req).toBe(false);
    expect('temperature' in req).toBe(false);
    expect('tool_choice' in req).toBe(false);
    expect(typeof req.system).toBe('string');

    const content = req.messages[0]!.content;
    expect(req.messages).toHaveLength(1);
    expect(content.map((b) => b.type)).toEqual(['text', 'image', 'text', 'image', 'text']);
    expect(content[0]!.text).toBe('t=0.5s');
    expect(content[1]!.source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: JPEG(1).toString('base64') });
    expect(content[2]!.text).toBe('t=2.0s');
    expect(content[3]!.source?.data).toBe(JPEG(2).toString('base64'));
    expect(content[4]!.text).toContain('LIST');
    expect(content[4]!.text).toContain('第二次嘗試');
    expect(JSON.stringify(f.requests)).not.toContain(KEY);
  });

  it('opts into server-side fallbacks for claude-opus-5-5', async () => {
    const f = fake([ok()]);
    await createAnalyst(cfg, f.client).analyse(frames, '', 'LIST');
    expect(f.requests[0]).toMatchObject({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  });

  it('sends no fallbacks for a model without them', async () => {
    const f = fake([ok()]);
    await createAnalyst({ ...cfg, model: 'claude-haiku-5-5', effort: 'medium' }, f.client).analyse(frames, '', 'LIST');
    expect('fallbacks' in f.requests[0]!).toBe(false);
    expect('betas' in f.requests[0]!).toBe(false);
    expect(f.requests[0]).toMatchObject({ model: 'claude-haiku-5-5', output_config: { effort: 'medium' } });
  });

  it("stop_reason 'refusal' → AnalysisFormatError (after one retry)", async () => {
    const f = fake([ok(null, { stop_reason: 'refusal' }), ok(null, { stop_reason: 'refusal' })]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBeInstanceOf(AnalysisFormatError);
    expect(f.requests).toHaveLength(2);
  });

  it("stop_reason 'max_tokens' and a null parsed_output are format errors", async () => {
    const a = fake([ok(good, { stop_reason: 'max_tokens' }), ok(null)]);
    await expect(createAnalyst(cfg, a.client).analyse(frames, '', 'L')).rejects.toBeInstanceOf(AnalysisFormatError);
    expect(a.requests).toHaveLength(2);
  });

  it('first call format error + second ok → resolves after exactly two calls, usage summed', async () => {
    const f = fake([ok(null, { stop_reason: 'refusal' }), ok()]);
    const res = await createAnalyst(cfg, f.client).analyse(frames, '', 'L');
    expect(res.raw).toEqual(good);
    expect(f.requests).toHaveLength(2);
    expect(res.usage).toEqual({ input: 2000, output: 400 });
  });

  it('usage counts every fallback attempt when iterations are reported', async () => {
    const f = fake([
      ok(good, {
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          iterations: [
            { type: 'message', input_tokens: 900, output_tokens: 0 },
            { type: 'fallback_message', input_tokens: 10, output_tokens: 5 },
          ],
        },
      }),
    ]);
    const res = await createAnalyst(cfg, f.client).analyse(frames, '', 'L');
    expect(res.usage).toEqual({ input: 910, output: 5 });
  });

  it('a structured-output parse failure from the SDK counts as a format error', async () => {
    const f = fake([new AnthropicError('Failed to parse structured output: x'), ok()]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).resolves.toMatchObject({ raw: good });
    expect(f.requests).toHaveLength(2);
  });

  it('two format errors → rejects', async () => {
    const f = fake([ok(null), ok(null)]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBeInstanceOf(AnalysisFormatError);
    expect(f.requests).toHaveLength(2);
  });

  it('an output over the anti-DoS bounds is a format error even if the client returned it', async () => {
    const big = { ...good, targets: Array.from({ length: 301 }, (_, i) => ({ key: `m${i}`, value: 0.1 })) };
    const f = fake([ok(big), ok(big)]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBeInstanceOf(AnalysisFormatError);
  });

  it('SDK HTTP errors (e.g. 429 after the SDK retries) propagate unchanged with no retry here', async () => {
    const boom = new RateLimitError(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 'slow down', new Headers());
    const f = fake([boom, ok()]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBe(boom);
    expect(f.requests).toHaveLength(1);
  });

  it('a client-side SDK error that is not a parse failure propagates with no retry', async () => {
    const boom = new AnthropicError('Could not resolve authentication method');
    const f = fake([boom, ok()]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBe(boom);
    expect(f.requests).toHaveLength(1);
  });

  it('other errors propagate unchanged', async () => {
    const boom = new Error('socket hang up');
    const f = fake([boom]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).rejects.toBe(boom);
    expect(f.requests).toHaveLength(1);
  });

  it('the final AnalysisFormatError carries the usage of both attempts', async () => {
    const f = fake([ok(null, { stop_reason: 'refusal' }), ok(null, { stop_reason: 'max_tokens' })]);
    const err = await createAnalyst(cfg, f.client)
      .analyse(frames, '', 'L')
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(AnalysisFormatError);
    expect((err as AnalysisFormatError).usage).toEqual({ input: 2000, output: 400 });
  });

  it('the SDK client gets the key only, a fixed host, a 10-minute timeout and one retry', () => {
    expect(ANALYST_TIMEOUT_MS).toBe(10 * 60 * 1000);
    expect(ANALYST_MAX_RETRIES).toBe(1);
    expect(anthropicClientOptions(KEY)).toEqual({
      apiKey: KEY,
      authToken: null,
      baseURL: 'https://api.anthropic.com',
      timeout: ANALYST_TIMEOUT_MS,
      maxRetries: ANALYST_MAX_RETRIES,
    });
  });

  it('six priorities and a 61-char title are used as they are, with no second (paid) call (M1)', async () => {
    const wide = {
      ...good,
      title: '題'.repeat(61),
      priorities: Array.from({ length: 6 }, (_, i) => ({ key: 'group:forearm', reason: `理由${i}` })),
    };
    const f = fake([ok(wide)]);
    await expect(createAnalyst(cfg, f.client).analyse(frames, '', 'L')).resolves.toMatchObject({ raw: wide });
    expect(f.requests).toHaveLength(1);
  });

  it('refuses no frames or non-JPEG data before any call', async () => {
    const f = fake([ok()]);
    const a = createAnalyst(cfg, f.client);
    await expect(a.analyse([], '', 'L')).rejects.toThrow();
    await expect(a.analyse([{ jpeg: Buffer.from('png?'), t: 0 }], '', 'L')).rejects.toThrow();
    expect(f.requests).toHaveLength(0);
  });
});

describe('RawAnalysisSchema bounds', () => {
  const parse = (v: unknown) => RawAnalysisSchema.safeParse(v).success;
  it('accepts a normal answer', () => expect(parse(good)).toBe(true));
  it('accepts what checkAnalysis trims anyway (6 priorities, a 61-char title, long text): no paid retry (M1)', () => {
    expect(parse({ ...good, priorities: Array.from({ length: 6 }, () => ({ key: 'k', reason: 'r' })) })).toBe(true);
    expect(parse({ ...good, title: 'x'.repeat(61) })).toBe(true);
    expect(parse({ ...good, summary: 'x'.repeat(1201) })).toBe(true);
    expect(parse({ ...good, confidenceReason: 'x'.repeat(201) })).toBe(true);
    expect(parse({ ...good, priorities: [{ key: 'k', reason: 'x'.repeat(201) }] })).toBe(true);
    expect(parse({ ...good, targets: [{ key: 'k'.repeat(81), value: 1 }] })).toBe(true);
  });
  it('keeps anti-DoS bounds on counts and lengths', () => {
    const cases: [number, (n: number) => unknown][] = [
      [300, (n) => ({ ...good, targets: Array.from({ length: n }, () => ({ key: 'k', value: 1 })) })],
      [20, (n) => ({ ...good, priorities: Array.from({ length: n }, () => ({ key: 'k', reason: 'r' })) })],
      [400, (n) => ({ ...good, title: 'x'.repeat(n) })],
      [4000, (n) => ({ ...good, summary: 'x'.repeat(n) })],
      [1000, (n) => ({ ...good, confidenceReason: 'x'.repeat(n) })],
      [1000, (n) => ({ ...good, priorities: [{ key: 'k', reason: 'x'.repeat(n) }] })],
      [200, (n) => ({ ...good, priorities: [{ key: 'k'.repeat(n), reason: 'r' }] })],
      [200, (n) => ({ ...good, targets: [{ key: 'k'.repeat(n), value: 1 }] })],
    ];
    for (const [max, make] of cases) {
      expect(parse(make(max))).toBe(true);
      expect(parse(make(max + 1))).toBe(false);
    }
    expect(parse({ ...good, confidence: 'certain' })).toBe(false);
  });
});
