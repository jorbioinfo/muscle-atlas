// docs/ids.md: every id a highlight file can use, generated from data/ (npm run docs:ids).
import type { Group, Muscle } from '../src/data/types.ts';

const sideText = (m: Muscle) => {
  if (m.meshes.L && m.meshes.R) return '左右（`<id>`、`<id>:L`、`<id>:R`）';
  if (m.meshes.M) return '正中（`<id>` 或 `<id>:M`）';
  return '—';
};
const cell = (s: string | null) => (s ?? '').replace(/\|/g, '\\|');

/** Pure: the Markdown of docs/ids.md (deterministic, so a test can tell when it is stale). */
export function renderIdsMarkdown(muscles: Muscle[], groups: Group[]): string {
  const lines: string[] = [];
  lines.push('# 代號清單');
  lines.push('');
  lines.push('> 由 `npm run docs:ids` 從 `data/muscles.json` 與 `data/groups.json` 產生，請不要手改。');
  lines.push('> 亮起檔（見 README 的「亮起檔」）的 `targets` 鍵只能用這裡的代號。');
  lines.push('');
  lines.push(`- 肌肉（含肌腱、筋膜、支持帶等結締組織）共 ${muscles.length} 個，肌群 ${groups.length} 個。`);
  lines.push('- 代號由英文學名產生。改英文名會改掉代號，舊的亮起檔就對不上；`tests/logic/ids.test.ts` 會因此失敗。');
  lines.push('- 中文名空白的，畫面上只顯示英文名。');
  lines.push('- 「左右」的肌肉：`<id>` 是兩側，`<id>:L`／`<id>:R` 是被觀察者自己的左／右側（不是畫面的左右）。');
  lines.push('');
  lines.push('## 肌群（鍵寫成 `group:<肌群代號>`，代表整個肌群的每條肌肉、兩側）');
  lines.push('');
  lines.push('| 肌群代號 | 中文名 | 條數 |');
  lines.push('|---|---|---|');
  for (const g of groups) lines.push(`| \`${g.id}\` | ${cell(g.nameZh)} | ${muscles.filter((m) => m.group === g.id).length} |`);
  lines.push('');
  lines.push('## 肌肉（依肌群）');
  for (const g of groups) {
    lines.push('');
    lines.push(`### ${cell(g.nameZh)}（\`group:${g.id}\`）`);
    lines.push('');
    lines.push('| 代號 | 中文名 | 英文名 | 側別 |');
    lines.push('|---|---|---|---|');
    for (const m of muscles.filter((x) => x.group === g.id)) {
      lines.push(`| \`${m.id}\` | ${cell(m.nameZh)} | ${cell(m.nameEn)} | ${sideText(m)} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}
