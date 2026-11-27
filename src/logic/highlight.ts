import type { Catalog, Side } from '../data/types.ts';

// 檔案格式（日後影片分析的輸出格式）
export interface HighlightFile {
  version: 1;
  title?: string;
  targets: Record<string, number>; // 鍵：'<muscleId>' 兩側；'<muscleId>:L'/':R' 單側；'group:<groupId>' 整個肌群；值為 0–1 強度
}

export interface ResolvedHighlight {
  intensities: Map<string, number>; // 鍵為 '<muscleId>:<Side>'
  unknown: string[]; // 目錄中找不到的鍵
}

export function parseHighlightFile(text: string): HighlightFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('亮起檔案不是有效的 JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error('亮起檔案格式錯誤：最外層必須是物件');
  }
  const obj = data as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`亮起檔案的 version 不支援（目前只支援 1，收到 ${JSON.stringify(obj.version)}）`);
  }
  const targets = obj.targets;
  if (typeof targets !== 'object' || targets === null || Array.isArray(targets)) {
    throw new Error('亮起檔案缺少 targets 物件');
  }
  for (const [key, value] of Object.entries(targets)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`targets 的「${key}」必須是有限數字，收到 ${JSON.stringify(value)}`);
    }
  }
  const file: HighlightFile = { version: 1, targets: targets as Record<string, number> };
  if (typeof obj.title === 'string') file.title = obj.title;
  return file;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const SIDES: readonly string[] = ['L', 'R', 'M'];

export function resolveHighlight(file: HighlightFile, catalog: Catalog): ResolvedHighlight {
  const unknown: string[] = [];
  const groupVals = new Map<string, number>();
  const muscleVals = new Map<string, number>();
  const sidedVals = new Map<string, number>(); // '<id>:<Side>'

  for (const [key, raw] of Object.entries(file.targets)) {
    const value = clamp01(raw);
    if (key.startsWith('group:')) {
      const gid = key.slice('group:'.length);
      if (catalog.groups.some((g) => g.id === gid)) groupVals.set(gid, value);
      else unknown.push(key);
      continue;
    }
    const idx = key.lastIndexOf(':');
    const id = idx === -1 ? key : key.slice(0, idx);
    const side = idx === -1 ? null : key.slice(idx + 1);
    const muscle = catalog.byId(id);
    if (!muscle || (side !== null && !SIDES.includes(side)) ||
        (side !== null && !muscle.meshes[side as Side])) {
      unknown.push(key);
    } else if (side === null) muscleVals.set(id, value);
    else sidedVals.set(`${id}:${side}`, value);
  }

  const intensities = new Map<string, number>();
  for (const m of catalog.muscles) {
    for (const side of SIDES) {
      if (!m.meshes[side as Side]) continue;
      const k = `${m.id}:${side}`;
      const v = sidedVals.get(k) ?? muscleVals.get(m.id) ?? groupVals.get(m.group);
      if (v !== undefined) intensities.set(k, v);
    }
  }
  return { intensities, unknown };
}
