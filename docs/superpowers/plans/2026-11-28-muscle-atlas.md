# 3D 肌肉解剖網站 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在本機執行的 three.js 全身肌肉圖譜：可順暢旋轉、用滑桿層層剝開、點選顯示正確名稱與放鬆方式，並能以一份 JSON 讓指定肌肉亮起。

**Architecture:** 離線資產流程（Blender 無頭匯出 Z-Anatomy 的肌肉與骨骼 → gltf-transform 壓縮成 glb）與一份手寫並經驗證的肌肉目錄（JSON）分開維護，兩者只靠「網格名稱 → 肌肉 id」對應。前端把所有判斷邏輯（分層透明度、亮起解析、搜尋）寫成不碰 three.js 的純函式並做單元測試；場景層只負責把結果套到網格上。

**Tech Stack:** Vite、TypeScript、three.js、Vitest、Blender（無頭模式 + Python 腳本）、@gltf-transform/cli（meshopt 壓縮）。

**Spec:** `docs/superpowers/specs/2026-11-28-muscle-atlas-design.md`

## Global Constraints

- 只在本機執行；介面文字為繁體中文（臺灣用語）。
- 硬體基準：MacBook Air M4、16 GB 記憶體、2560×1664 Retina。互動全程 60fps。
- **記憶體（使用者特別交代）：**
  - 重量級程序一次只跑一個：Blender 匯出、gltf-transform 壓縮、開發伺服器加瀏覽器，三者不同時進行。Blender 匯出期間不平行派出其他代理。
  - Blender 一律用無頭模式（`--background`），匯出腳本只載入需要的集合，結束即退出。若 Blender 常駐記憶體超過 8 GB，改為分區域（頭頸、軀幹、上肢、下肢）分批匯出再合併。
  - 瀏覽器端：壓縮後 glb 目標 30–80 MB；單一 glb 超過 80 MB 或三角面總數超過 300 萬就先減面。幾何與材質不重複建立，材質共用；淡出到 0 的網格設 `visible = false`。`renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`。
  - 後製效果壓不住幀率或記憶體時，先降後製、再減面。
- 磁碟：剩餘約 15 GB，整個專案（含原始模型與 Blender）控制在 3 GB 內；原始 .blend 與中間檔放 `assets-src/`，不進版控。
- 畫面上只有：模型、分層滑桿、搜尋框、被選取肌肉的資訊卡、角落一行來源標示（Z-Anatomy，CC BY-SA）。不加其他面板或設定。
- 寧可少標，不可標錯：找不到可靠中文譯名的肌肉只顯示英文學名。
- 放鬆內容為一般保健資訊，資訊卡註明「非醫療建議」。
- 下載任何檔案（Blender、Z-Anatomy）前，先向使用者說明檔名、來源、大小並取得同意。
- 版控為本機 git，不推送到任何遠端。

**與設計文件的一處差異（計畫的決定）：** 肌肉的主要 `id` 採用由英文學名產生的可讀代號（例：`flexor-digitorum-profundus`），標準解剖編號（FMA/TA2）若來源有提供則存為 `standardId` 欄位。理由：日後影片分析要直接產出這些 id，可讀代號不易出錯，也不受來源是否提供編號影響。

## Review Focus

1. 亮起用的 JSON 格式錯誤或不是 JSON → 不當機，畫面顯示一行錯誤訊息，模型維持原狀。（Task 5、Task 9）
2. 亮起 JSON 含目錄中不存在的 id → 其餘照常亮起，未知 id 列在提示中。（Task 5）
3. 點到已被滑桿剝掉（淡出）的肌肉所在位置 → 點選應穿透到底下仍可見的肌肉，不會選到看不見的東西。（Task 4、Task 7）
4. 搜尋輸入英文、部分字、大小寫不同或查無結果 → 英文與中文都能比對，查無結果顯示「找不到」，不出錯。（Task 6）
5. 模型檔載入慢或失敗 → 顯示載入進度；失敗時顯示可讀的錯誤訊息而非空白畫面。（Task 7）

---

## 檔案結構

```
muscle-atlas/
  assets-src/                 # 原始 .blend 與中間檔（.gitignore）
  tools/
    inspect_blend.py          # Blender：列出集合、物件、面數 → assets-src/inventory.json
    export_muscles.py         # Blender：匯出肌肉與骨骼 → assets-src/raw.glb
    compress.sh               # gltf-transform：raw.glb → public/models/body.glb
    validate-catalog.ts       # 驗證目錄與 glb 的網格名稱互相對得上
  data/
    muscles.json              # 肌肉目錄（手寫 + 驗證）
    groups.json               # 肌群：名稱、動作、放鬆
  public/models/body.glb
  public/highlights/sample.json
  src/
    data/types.ts             # Muscle、Group、Catalog、HighlightFile 型別
    data/catalog.ts           # 載入目錄、查詢
    logic/layers.ts           # 純函式：分層透明度
    logic/highlight.ts        # 純函式：亮起解析
    logic/search.ts           # 純函式：搜尋
    scene/viewer.ts           # renderer、相機、控制、燈光、後製
    scene/model.ts            # 載入 glb、網格 ↔ 肌肉 id 對應
    scene/apply.ts            # 把透明度、選取、熱度套到網格
    scene/picking.ts          # 滑鼠移過與點選
    ui/slider.ts  ui/search.ts  ui/card.ts
    main.ts
  tests/logic/*.test.ts
```

---

### Task 1：取得並盤點 Z-Anatomy（含停損點）

**Files:**
- Create: `.gitignore`、`tools/inspect_blend.py`、`assets-src/inventory.json`（產出，不進版控）、`docs/asset-findings.md`

**Interfaces:**
- Produces: `docs/asset-findings.md`，記錄：下載來源與授權、.blend 大小、肌肉物件的命名規則、是否帶標準編號、是否有深淺分層、左右是否分開、一條肌肉是否拆成多段、肌肉與骨骼的總面數、Blender 匯入時的記憶體峰值。後續所有任務以此為準。

- [ ] **Step 1：** `git init`，建立 `.gitignore`（`node_modules`、`dist`、`assets-src`）。
- [ ] **Step 2：** 查出 Z-Anatomy 與 Blender 的官方下載來源、檔名、大小、授權，向使用者報告並取得下載同意。未同意則停止。
- [ ] **Step 3：** 安裝 Blender；下載 Z-Anatomy 到 `assets-src/`。
- [ ] **Step 4：** 寫 `tools/inspect_blend.py`：無頭開啟 .blend，輸出每個集合的路徑、其中每個網格物件的名稱、面數、自訂屬性到 `assets-src/inventory.json`。
- [ ] **Step 5：** 執行 `blender --background <檔案> --python tools/inspect_blend.py`，同時以 `/usr/bin/time -l` 記錄記憶體峰值。
- [ ] **Step 6：** 寫 `docs/asset-findings.md`。逐一核對這 12 條攀岩重點肌肉是否存在且可辨識：屈指深肌、屈指淺肌、肱肌、肱橈肌、背闊肌、棘上肌、棘下肌、小圓肌、肩胛下肌、前鋸肌、菱形肌（大、小）、斜方肌。
- [ ] **Step 7（停損點）：** 若超過約兩成的肌肉物件無法可靠對應到名稱，或上述重點肌肉有缺，**停止並回報使用者**，不自行改用其他來源。
- [ ] **Step 8：** Commit。

### Task 2：匯出與壓縮模型

**Files:**
- Create: `tools/export_muscles.py`、`tools/compress.sh`、`public/models/body.glb`

**Interfaces:**
- Consumes: `docs/asset-findings.md` 的命名規則與集合路徑。
- Produces: `public/models/body.glb`。其中每個網格節點的 `name` 為 `m:<來源物件名>`（肌肉與其肌腱）或 `b:<來源物件名>`（骨骼）。模型採標準解剖站姿、Y 軸朝上、單位公尺、原點在兩腳之間的地面。

- [ ] **Step 1：** 寫 `export_muscles.py`：只選肌肉（含肌腱）與骨骼集合，套用變形，依上述規則改名，匯出 `assets-src/raw.glb`（不含貼圖、不含動畫）。記憶體超過 8 GB 時改分區域匯出。
- [ ] **Step 2：** 寫 `compress.sh`：`gltf-transform` 依序 `dedup` → `weld` → 必要時 `simplify` → `meshopt`，輸出 `public/models/body.glb`。
- [ ] **Step 3：** 驗證：`gltf-transform inspect public/models/body.glb`。通過條件：檔案 ≤ 80 MB、三角面 ≤ 300 萬、所有網格名稱以 `m:` 或 `b:` 開頭。
- [ ] **Step 4：** Commit（glb 進版控；raw 不進）。

### Task 3：專案骨架、型別與肌肉目錄

**Files:**
- Create: `package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`、`src/data/types.ts`、`src/data/catalog.ts`、`data/muscles.json`、`data/groups.json`、`tools/validate-catalog.ts`
- Test: `tests/logic/catalog.test.ts`

**Interfaces:**
- Produces:

```ts
// src/data/types.ts
export type Side = 'L' | 'R' | 'M';            // M = 正中、不分側
export interface Muscle {
  id: string;            // 例 'flexor-digitorum-profundus'（不含側別）
  nameEn: string;
  nameZh: string | null; // 無可靠譯名時為 null
  standardId?: string;
  group: string;         // Group.id，恰好一個
  region: 'head-neck' | 'trunk' | 'upper-limb' | 'lower-limb';
  layer: number;         // 1 = 最淺；同一 region 內連續整數
  meshes: Partial<Record<Side, string[]>>; // glb 節點名（含 'm:' 前綴）
  actions?: string;      // 個別內容；沒有就沿用肌群
  release?: Release;
}
export interface Release { stretch: string; pressure: string; caution?: string; }
export interface Group { id: string; nameZh: string; actions: string; release: Release | null; }
export interface Catalog {
  muscles: Muscle[]; groups: Group[];
  byId(id: string): Muscle | undefined;
  byMesh(nodeName: string): { muscle: Muscle; side: Side } | undefined;
  depthOf(m: Muscle): number;   // (layer-1)/(該 region 最大 layer-1)，該 region 只有一層時為 1
  infoFor(m: Muscle): { actions: string; release: Release | null }; // 個別優先，否則肌群
}
// src/data/catalog.ts
export function buildCatalog(muscles: Muscle[], groups: Group[]): Catalog;
```

- [ ] **Step 1：** `npm create vite`（vanilla-ts），安裝 `three`、`vitest`、`@types/three`、`tsx`。
- [ ] **Step 2：** 寫 `tests/logic/catalog.test.ts`：
  - `depthOf`：region 內 layer 1/2/3 → 0 / 0.5 / 1；region 只有一層 → 1。
  - `byMesh('m:xxx')` 回傳正確肌肉與側別；未知名稱回傳 `undefined`。
  - `infoFor`：有個別 `release` 用個別的；沒有則用肌群的；肌群 `release` 為 null 時回傳 null。
- [ ] **Step 3：** 執行 `npx vitest run`，確認失敗。實作 `buildCatalog`，再跑到通過。
- [ ] **Step 4：** 撰寫 `data/groups.json` 與 `data/muscles.json`，涵蓋 glb 內全部肌肉。
  - `nameEn` 取自來源物件名；`nameZh` 採臺灣通用解剖學譯名，無把握者填 null。
  - `layer`：來源有分層則沿用，否則每個 region 依標準解剖學指派 3–5 層。
  - `actions` 與 `release` 以肌群為單位撰寫；Task 1 的 12 條重點肌肉另寫個別內容。臉部表情肌與眼、耳、喉的小肌肉所屬肌群 `release` 為 null。
- [ ] **Step 5：** 寫 `tools/validate-catalog.ts`（`npx tsx tools/validate-catalog.ts`）。檢查並在不符時以非零結束：
  glb 中每個 `m:` 節點恰好屬於一條肌肉；目錄中每個 mesh 名稱都存在於 glb；id 不重複；每個 `group` 存在；每個 region 的 layer 為從 1 起的連續整數；有 `L` 就有 `R`。
- [ ] **Step 6：** 執行驗證到通過。Commit。

### Task 4：分層透明度（純函式）

**Files:**
- Create: `src/logic/layers.ts`
- Test: `tests/logic/layers.test.ts`

**Interfaces:**
- Produces:

```ts
export const FADE_WIDTH = 0.25;
/** depth 與 slider 皆為 0–1；slider=0 全部顯示，slider=1 只剩最深層 */
export function layerOpacity(depth: number, slider: number): number;
// = clamp(1 - (slider - depth) / FADE_WIDTH, 0, 1)
export function isPickable(opacity: number): boolean; // opacity > 0.5
```

- [ ] **Step 1：** 測試：
  - `layerOpacity(0, 0) === 1`；`layerOpacity(0, 0.125) === 0.5`；`layerOpacity(0, 0.25) === 0`；`layerOpacity(0, 1) === 0`
  - `layerOpacity(1, 1) === 1`（最深層永不消失）
  - `layerOpacity(0.5, 0.4) === 1`（還沒輪到的層不受影響）
  - `isPickable(0.5) === false`；`isPickable(0.51) === true`
- [ ] **Step 2：** 跑測試確認失敗 → 實作 → 通過 → Commit。

### Task 5：亮起解析（純函式）

**Files:**
- Create: `src/logic/highlight.ts`、`public/highlights/sample.json`
- Test: `tests/logic/highlight.test.ts`

**Interfaces:**
- Consumes: `Catalog`
- Produces：

```ts
// 檔案格式（日後影片分析的輸出格式）
export interface HighlightFile {
  version: 1;
  title?: string;
  targets: Record<string, number>; // 鍵見下，值為 0–1 強度
}
// 鍵的寫法：'<muscleId>' 兩側；'<muscleId>:L' 或 ':R' 單側；'group:<groupId>' 整個肌群兩側
export interface ResolvedHighlight {
  intensities: Map<string, number>; // 鍵為 '<muscleId>:<Side>'
  unknown: string[];                // 目錄中找不到的鍵
}
export function parseHighlightFile(text: string): HighlightFile; // 格式不符時 throw Error，訊息為中文可讀
export function resolveHighlight(file: HighlightFile, catalog: Catalog): ResolvedHighlight;
```

- [ ] **Step 1：** 測試：
  - `'biceps-brachii': 0.8` → `biceps-brachii:L` 與 `:R` 皆 0.8。
  - `'biceps-brachii:L': 0.8` → 只有 L。
  - `'group:forearm-flexors': 0.4` → 該肌群所有肌肉兩側皆 0.4。
  - 肌群 0.9 加上其中一條肌肉 0.3 → 該肌肉為 0.3（個別優先），其餘 0.9。
  - 同一肌肉同時給兩側鍵 0.5 與單側鍵 `:L` 0.7 → L 為 0.7、R 為 0.5（較明確者優先）。
  - 強度 1.7 → 夾到 1；-0.2 → 夾到 0。
  - 未知鍵 `'nope'` → 出現在 `unknown`，其餘照常。
  - `parseHighlightFile('not json')`、缺 `targets`、`version` 不是 1、值不是數字 → 皆 throw。
- [ ] **Step 2：** 跑測試確認失敗 → 實作 → 通過。
- [ ] **Step 3：** 寫 `public/highlights/sample.json`：一份「抱石後」範例（前臂屈肌群 0.9、背闊肌 0.7、肱肌 0.6、左側棘下肌 0.4）。Commit。

### Task 6：搜尋（純函式）

**Files:**
- Create: `src/logic/search.ts`
- Test: `tests/logic/search.test.ts`

**Interfaces:**
- Produces: `export function searchMuscles(query: string, catalog: Catalog, limit?: number): Muscle[]`（預設 `limit = 8`；每條肌肉只出現一次，不分側）

- [ ] **Step 1：** 測試：
  - `'屈指'` 找到屈指深肌與屈指淺肌。
  - `'FLEXOR dig'`（大小寫混用、部分字）找到相同兩條。
  - 名稱開頭符合者排在只是包含者之前。
  - 空字串或只有空白 → `[]`；`'zzzz'` → `[]`。
  - `nameZh` 為 null 的肌肉仍可用英文找到，且不拋錯。
- [ ] **Step 2：** 跑測試確認失敗 → 實作 → 通過 → Commit。

### Task 7：場景——載入、操控、分層、點選

**Files:**
- Create: `src/scene/viewer.ts`、`src/scene/model.ts`、`src/scene/apply.ts`、`src/scene/picking.ts`、`src/ui/slider.ts`、`src/main.ts`
- Modify: `index.html`

**Interfaces:**
- Consumes: `Catalog`、`layerOpacity`、`isPickable`
- Produces：

```ts
// viewer.ts
export interface Viewer { scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls;
  renderer: THREE.WebGLRenderer; focusOn(box: THREE.Box3): void; requestRender(): void; }
export function createViewer(canvas: HTMLCanvasElement): Viewer;
// model.ts
export interface BodyModel { root: THREE.Object3D;
  meshesOf(muscleId: string, side: Side): THREE.Mesh[]; allMuscleMeshes(): THREE.Mesh[]; }
export function loadBody(url: string, catalog: Catalog, onProgress: (ratio: number) => void): Promise<BodyModel>;
// apply.ts
export interface VisualState { slider: number; hovered: string | null;  // 鍵為 '<id>:<Side>'
  selected: string[];  // 空陣列 = 未選取；在模型上點選為一個鍵，從搜尋選取為左右兩個鍵
  solo: boolean; heat: Map<string, number> | null; }
export function applyState(model: BodyModel, catalog: Catalog, state: VisualState): void;
// picking.ts
export function createPicker(viewer: Viewer, model: BodyModel, catalog: Catalog,
  getState: () => VisualState, on: { hover(key: string | null): void; select(key: string | null): void }): void;
// slider.ts
export function createSlider(el: HTMLElement, onChange: (value01: number) => void): void;
```

- [ ] **Step 1：** `createViewer`：`OrbitControls` 開啟阻尼（`enableDamping`、`dampingFactor ≈ 0.08`），限制縮放距離不穿入模型；深色中性背景、主光加輪廓光加環境光；`setPixelRatio(Math.min(devicePixelRatio, 2))`。只在有變化時重繪（控制器變動、狀態變動、動畫進行中）。
- [ ] **Step 2：** `loadBody`：`GLTFLoader` 加 `MeshoptDecoder`；肌肉共用一份基礎材質（以 `onBeforeCompile` 或逐網格 uniform 帶入個別透明度與顏色，不為每個網格複製貼圖）；骨骼用一個低調的共用材質，且不加入可點選清單。載入中顯示進度，失敗時在畫面顯示「模型載入失敗」與原因。
- [ ] **Step 3：** `applyState`：每個肌肉網格的不透明度 = `layerOpacity(catalog.depthOf(m), state.slider)`；為 0 時 `visible = false`。`solo` 為真時只顯示 `selected`。有 `selected` 且非 solo 時其餘肌肉降為低彩度。
- [ ] **Step 4：** `createPicker`：射線只對 `isPickable(opacity)` 為真的肌肉網格檢測（解決 Review Focus 3）；拖曳旋轉結束時不觸發點選（位移超過 4px 視為拖曳）；點空白處或按 Esc → `select(null)`。
- [ ] **Step 5：** 滑桿：`<input type="range" min=0 max=1 step=0.001>` 加上「淺」「深」標示，拖動即時更新。選取時 `viewer.focusOn` 以約 0.6 秒的緩動移近。
- [ ] **Step 6：** 以瀏覽器實測（`npm run dev`）：旋轉縮放有慣性；滑桿由淺到深平順剝開；把滑桿拉到一半後點選，選到的是看得見的那一層；以瀏覽器效能工具確認旋轉時維持 60fps，記下 JS heap 與 GPU 記憶體用量寫入 `docs/asset-findings.md`。不達標則依 Global Constraints 降後製或回 Task 2 減面。
- [ ] **Step 7：** Commit。

### Task 8：資訊卡與搜尋介面

**Files:**
- Create: `src/ui/card.ts`、`src/ui/search.ts`、`src/style.css`
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: `searchMuscles`、`Catalog.infoFor`、`VisualState`
- Produces：`createCard(el, catalog, on: { solo(on: boolean): void; close(): void })` 回傳 `{ show(key: string | null): void }`；`createSearch(el, catalog, onPick: (muscleId: string) => void)`

- [ ] **Step 1：** 資訊卡內容：中文名（null 時只顯示英文）、英文學名、左或右、所屬肌群、動作、放鬆（伸展、按壓、注意事項）、「只看這條」切換、一行「一般保健資訊，非醫療建議」。肌群無放鬆內容時該區塊不顯示。
- [ ] **Step 2：** 搜尋框：輸入即列出結果（最多 8 筆，鍵盤上下與 Enter 可選）；查無結果顯示「找不到」。從搜尋選取時左右兩側同時標示，並自動把滑桿移到該肌肉剛好露出的位置（`slider = depthOf(m)`）。
- [ ] **Step 3：** 滑鼠移過肌肉時在游標旁顯示名稱。角落加一行來源標示：「模型：Z-Anatomy（CC BY-SA）」。
- [ ] **Step 4：** 瀏覽器實測：搜尋「屈指深肌」→ 表層自動剝開、兩側標示、卡片內容正確；Esc 關閉。Commit。

### Task 9：亮起機制接上畫面

**Files:**
- Modify: `src/main.ts`、`src/scene/apply.ts`、`src/ui/card.ts`
- Create: `src/ui/heat-list.ts`

**Interfaces:**
- Consumes: `parseHighlightFile`、`resolveHighlight`
- Produces：`window.muscleAtlas.highlight(file: HighlightFile | null): void`（日後影片分析的唯一進入點）；網址參數 `?highlight=<檔名>` 會讀取 `public/highlights/<檔名>.json`。

- [ ] **Step 1：** `applyState` 處理 `heat`：有熱度的肌肉依強度套用色階（低→高：暖黃→橘→紅），沒有熱度的肌肉降為低彩度半透明，使被標示的深層肌肉也看得見。
- [ ] **Step 2：** 亮起時，資訊卡位置改顯示清單：依強度由高到低列出被標示的肌肉，點其中一項即選取並顯示其放鬆方式。清單上方有「清除」。
- [ ] **Step 3：** 錯誤處理：檔案讀不到、格式錯誤 → 畫面顯示一行錯誤訊息、模型維持原狀；`unknown` 不為空時顯示「有 N 個代號無法辨識」。檔名只允許英數、連字號與底線，其餘一律拒絕。
- [ ] **Step 4：** 瀏覽器實測：`?highlight=sample` 正確亮起、清單順序正確；`?highlight=不存在` 顯示錯誤且不當機。Commit。

### Task 10：質感與總驗收

**Files:**
- Modify: `src/scene/viewer.ts`、`src/scene/apply.ts`、`src/style.css`
- Create: `docs/acceptance.md`

- [ ] **Step 1：** 質感：肌肉材質（帶些微次表面感的暖紅、沿肌纖維方向的細微高光若來源有法線資料則使用）、柔和接觸陰影或環境遮蔽、選取時的輪廓光或描邊、進場時鏡頭緩緩推入一次。每加一項效果就重測 60fps 與記憶體；壓不住就拿掉。
- [ ] **Step 2：** 解剖抽查（由獨立的驗證者執行，不是寫資料的人）：對照解剖學參考資料抽查至少 30 條肌肉的名稱、左右、深淺層，必含 Task 1 的 12 條重點肌肉。結果寫入 `docs/acceptance.md`。有錯就修正 `data/muscles.json` 並重跑 `validate-catalog`。
- [ ] **Step 3：** 逐區域檢查滑桿：頭頸、軀幹、上肢、下肢各自由淺到深，露出的順序符合解剖學深淺關係。
- [ ] **Step 4：** 跑 `npx vitest run`、`npx tsx tools/validate-catalog.ts`、`npm run build`，全部通過。確認專案資料夾總大小 ≤ 3 GB。
- [ ] **Step 5：** Commit。向使用者展示成品。
