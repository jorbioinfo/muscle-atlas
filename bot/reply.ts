import type { CheckedAnalysis } from './types.ts';

/** Telegram's limit for one text message. */
const TELEGRAM_MAX = 4096;
const DISCLAIMER = '依畫面推估，不是量測。';

/** Fixed bot texts. Sent as plain text (no parse mode), so nothing here needs escaping. */
export const MESSAGES = {
  received: '收到影片了，正在分析，大約需要一兩分鐘。',
  help: '傳一段攀岩影片給我（檔案 20 MB 以內），我會看畫面推估哪些肌肉出力最多、建議先放鬆哪幾條，回覆文字說明和一個能在網站上看亮起肌肉的連結。',
  tooBig: '影片檔案太大了，請剪短或降低畫質後再傳一次。',
  notVideo: '請直接傳攀岩影片給我，照片或其他檔案沒辦法分析。',
  notClimbing: '畫面看起來不像攀岩，這次沒有分析。',
  failed: '這次分析失敗了，請稍後再傳一次。',
  dailyLimit: '今天的分析次數已經用完了，明天再傳吧。',
  sparseNote: '影片超過三分鐘，取樣的畫面間隔比較大，細節可能會漏掉。',
} as const;

const CONFIDENCE_ZH: Record<CheckedAnalysis['confidence'], string> = { high: '高', medium: '中', low: '低' };

/** At most `max` UTF-16 units (Telegram's count is never larger), never splitting a surrogate pair. */
function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  if (max <= 1) return '';
  let out = '';
  for (const cp of s) {
    if (out.length + cp.length + 1 > max) break;
    out += cp;
  }
  return out + '…';
}

interface Parts {
  title: string;
  summary: string;
  reasons: string[];
  confidenceReason: string;
}

function build(a: CheckedAnalysis, p: Parts, link: string, sparse: boolean): string {
  const blocks: string[] = [`【${p.title}】`];
  if (p.summary) blocks.push(p.summary);
  if (a.priorities.length > 0) {
    const rows = a.priorities.map((pr, i) => {
      const reason = p.reasons[i] ?? '';
      return reason ? `${i + 1}. ${pr.name}：${reason}` : `${i + 1}. ${pr.name}`;
    });
    blocks.push(['建議先放鬆：', ...rows].join('\n'));
  }
  const conf = `可信度：${CONFIDENCE_ZH[a.confidence] ?? '低'}${p.confidenceReason ? `。${p.confidenceReason}` : ''}`;
  blocks.push([conf, ...(sparse ? [MESSAGES.sparseNote] : []), DISCLAIMER].join('\n'));
  blocks.push(`在網站上看亮起的肌肉：\n${link}`);
  return blocks.join('\n\n');
}

/**
 * The analysis reply, plain text, at most 4096 characters, always with the estimate disclaimer and
 * the link alone on the last line. When too long, the summary is trimmed first, then the reasons.
 */
export function composeReply(a: CheckedAnalysis, link: string, opts: { sparse: boolean }): string {
  if (link === '' || /\s/.test(link)) throw new Error('分析連結格式不正確');
  const p: Parts = {
    title: a.title,
    summary: a.summary,
    reasons: a.priorities.map((pr) => pr.reason),
    confidenceReason: a.confidenceReason,
  };
  let out = build(a, p, link, opts.sparse);
  if (out.length <= TELEGRAM_MAX) return out;

  // 1. Summary: drop exactly the overflow.
  p.summary = cut(p.summary, p.summary.length - (out.length - TELEGRAM_MAX));
  out = build(a, p, link, opts.sparse);
  if (out.length <= TELEGRAM_MAX) return out;

  // 2. Reasons: the largest common length that fits.
  p.summary = '';
  const full = a.priorities.map((pr) => pr.reason);
  let lo = 0;
  let hi = Math.max(0, ...full.map((r) => r.length));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const fits = build(a, { ...p, reasons: full.map((r) => cut(r, mid)) }, link, opts.sparse).length <= TELEGRAM_MAX;
    if (fits) lo = mid;
    else hi = mid - 1;
  }
  p.reasons = full.map((r) => cut(r, lo));
  out = build(a, p, link, opts.sparse);
  if (out.length <= TELEGRAM_MAX) return out;

  // 3. Only a huge link gets here: shed the remaining free text.
  p.confidenceReason = '';
  p.title = cut(p.title, 20);
  out = build(a, p, link, opts.sparse);
  if (out.length <= TELEGRAM_MAX) return out;
  throw new Error('回覆超過 Telegram 的長度上限');
}
