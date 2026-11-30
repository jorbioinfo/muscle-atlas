# 肌肉圖譜

在自己電腦上執行的 3D 全身肌肉圖譜。可以轉動模型，用滑桿由淺到深一層層剝開肌肉；點一條肌肉，就看到它的中文名、英文學名、動作和放鬆方式。也可以用一份 JSON 讓指定的肌肉亮起來（給之後的攀岩影片分析用）。

只在本機使用。放鬆內容是一般保健資訊，不是醫療建議。

## 啟動

需要 Node.js（24 版測過）。

```sh
npm ci          # 第一次：照 package-lock.json 安裝套件（需要網路）
npm run dev     # 啟動開發伺服器
```

用瀏覽器打開 http://localhost:5173 。要停止時，在終端機按 Ctrl+C。

想先建置再開，也可以：

```sh
npm run build    # 輸出到 dist/
npm run preview  # 用 http://localhost:4173 開 dist/ 的內容
```

不能直接用瀏覽器打開 `dist/index.html`（`file://` 不會執行），只會看到一行提示。

## 操作

- **轉動**：在模型上拖曳。**平移**：右鍵拖曳，或按住 Shift、⌘ 或 Ctrl 再拖曳。**縮放**：滾輪或觸控板兩指縮放。
- **分層滑桿**（畫面下方，淺 → 深）：往右拖，肌肉由淺到深一層層淡出。貼在骨頭上的肌肉（例如屈指深肌、股中間肌、旋轉肌袖）會留到最後，所以滑到底時每個部位都還看得到最深的那層。也可以先按 Tab 選到滑桿再用鍵盤調整：方向鍵每按一下移動 0.02，PageUp／PageDown 每次 0.1，Home、End 直接到最淺、最深。
- **搜尋**：按 `/` 或 ⌘K 跳到左上角的搜尋框，中文、英文、部分字都可以（例如「屈指」「flexor dig」「闊背肌」「足底筋膜」）。↑↓ 選擇，Enter 打開。選好後框裡的字會反白，直接打下一個名字就會取代它。
- **全身**：滑桿左邊的「全身」按鈕（或在搜尋框以外按 `0`）讓鏡頭回到一開始的全身視角。選取不會取消，Esc 照舊只取消選取。
- **點肌肉**：顯示資訊卡（名稱、左或右、所屬肌群、動作、放鬆）。點空白處或按 Esc 取消。從搜尋選的肌肉兩側一起標示，滑桿會移到剛好露出它的位置，鏡頭也會轉到看得到它的那一面（例如背闊肌會轉到背面）。
- **只看這條**：資訊卡上的按鈕，只顯示選取的肌肉，再按一次恢復。
- **亮起清單**：有亮起的肌肉時，右側列出它們（強度高的在前）。點一列看那條肌肉的放鬆方式，「‹ 清單」回到清單，「清除」結束亮起。

## 亮起檔

讓指定的肌肉依強度亮起（暖黃 → 橘 → 紅）並列出放鬆方式。之後的攀岩影片分析只要產生這種檔案即可。

**放哪裡、怎麼開**

- 檔案放在 `public/highlights/<名稱>.json`。名稱只能用英文字母、數字、連字號 `-` 和底線 `_`。
- 在開發伺服器打開 `http://localhost:5173/?highlight=<名稱>`（不加 `.json`）。
- 也可以不放檔案，把整份內容放進連結：`http://localhost:5173/#h=1.<內容>`（Telegram 機器人傳來的分析連結就是這種）。`<內容>` 由 `src/logic/link.ts` 的 `buildHighlightUrl` 產生。網址同時有 `#h=` 和 `?highlight=` 時以 `#h=` 為準；連結不完整或格式不對時，畫面顯示一行錯誤，模型維持原狀。按「清除」會把 `#h=` 從網址拿掉；沒清除前重新整理，仍會顯示同一份。
- `npm run preview` 開的是建置當時 `dist/` 的內容：新增或修改檔案後要重新 `npm run build`。

**格式**

```json
{
  "version": 1,
  "title": "抱石後（範例）",
  "targets": {
    "group:forearm-flexors": 0.9,
    "latissimus-dorsi": 0.7,
    "brachialis": 0.6,
    "infraspinatus:L": 0.4
  }
}
```

這就是 `public/highlights/sample.json`，用 `?highlight=sample` 打開。

- `version`：必須是數字 `1`。
- `title`：選填，清單上方的標題；沒有時顯示「亮起的肌肉」。
- `targets`：鍵 → 強度。強度必須是有限數字，建議 0 到 1：大於 1 當成 1，小於 0 當成 0。**0 表示沒有用到：不亮，也不列出。**`NaN`、`Infinity`、字串、`null` 會讓整份檔案被拒絕，畫面顯示一行錯誤，模型維持原狀。

**鍵的寫法**（代號見 [docs/ids.md](docs/ids.md)）

| 鍵 | 意思 |
|---|---|
| `<代號>` | 那條肌肉的兩側；正中的肌肉（例如橫膈）只有一個 |
| `<代號>:L`、`<代號>:R` | 只有左側、只有右側 |
| `<代號>:M` | 正中的肌肉（等同 `<代號>`） |
| `group:<肌群代號>` | 整個肌群的每一條肌肉，兩側 |

- 同一條肌肉被好幾個鍵指到時：**單側鍵優先於不分側的鍵，不分側的鍵優先於肌群鍵**。例如 `"group:forearm-flexors": 0.9` 加上 `"flexor-digitorum-profundus:L": 0.3`，左側屈指深肌是 0.3，其他前臂屈肌都是 0.9。
- **L／R 是被觀察者自己的左右（解剖學上的左右），不是畫面上的左右。** 正面拍攝時，畫面右邊是攀爬者的左手；自拍或鏡像的影片又會再反過來。先確定是哪一隻手，再寫 L 或 R。
- 肌群是解剖分區，不是動作分類。例如肱橈肌屬於 `forearm-extensors`（前臂伸肌群），所以「彎手肘的肌肉」要逐條寫：`biceps-brachii`、`brachialis`、`brachioradialis`。
- 目錄裡沒有的鍵不會亮。畫面只顯示「有 N 個代號無法辨識」（畫面上不顯示代號），完整的清單會用 `console.warn` 印在瀏覽器主控台，也會由下面的 API 回傳。如果整份檔案沒有任何一條能亮，模型維持原狀，只顯示這行提示。

**程式介面**

```js
window.addEventListener('muscleatlas:ready', () => {
  const result = window.muscleAtlas.highlight({ version: 1, targets: { 'brachialis': 0.6 } });
  // result = { lit: 2, unknown: [] }
});
```

- `window.muscleAtlas` 要等模型載入完才存在：監聽 `window` 的 `muscleatlas:ready` 事件，或檢查 `window.muscleAtlas?.ready === true`。
- `highlight(物件)` 接受和檔案相同格式的物件，回傳 `{ lit, unknown }`：`lit` 是亮起的單側數（左右各算一個），`unknown` 是無法辨識的鍵。格式錯誤時回傳 `{ lit: 0, unknown: [] }`，畫面顯示錯誤原因。
- `highlight(null)` 清除亮起。
- 新的一份會取代前一份，並把網址上的 `?highlight=` 和 `#h=` 拿掉，重新整理時不會又載入舊的。

## 代號清單

全部 228 個肌肉代號（中文名、英文名、左右）和 38 個肌群代號在 [docs/ids.md](docs/ids.md)，由 `npm run docs:ids` 從 `data/` 產生。

代號是由英文學名產生的，修正英文名就會改掉代號，舊的亮起檔就對不上。`tests/logic/ids.test.ts` 把代號固定下來：代號一改，測試就會失敗。

## 資料檢查

```sh
npm test                # 單元測試
npx tsc --noEmit        # 型別檢查
npm run verify:data     # 目錄驗證、遮蔽稽核（含自我測試）、名稱稽核，約 4 秒
npm run check:glb       # 檢查 public/models/body.glb 本身
```

`npm run check` 會再拿 glb 和原始盤點資料比對，需要 `assets-src/`（不進版控）。一般從 git 取得的專案沒有 `assets-src/`，請用 `npm run check:glb`。

## 重新匯出模型

平常不需要。需要 Blender 5.3（裝在 `/Applications/Blender.app`）和 `assets-src/extracted/Z-Anatomy/Startup.blend`。

```sh
npm run export       # Blender 無頭模式匯出肌肉與骨骼 → assets-src/raw.glb（記憶體約 2–4 GB）
npm run compress     # 壓縮 → public/models/body.glb
npm run check        # 檢查 glb
npm run verify:data  # 再確認目錄與 glb 對得上
```

一次只跑一個重量級程序：Blender 匯出、壓縮、開發伺服器加瀏覽器，不要同時進行。

## 檔案地圖

| 路徑 | 內容 |
|---|---|
| `data/muscles.json` | 肌肉目錄：代號、中英文名、左右網格、區域與層次、`floor`、動作、放鬆 |
| `data/groups.json` | 肌群：名稱、動作、放鬆 |
| `public/models/body.glb` | 模型（肌肉與骨骼） |
| `public/highlights/` | 亮起檔 |
| `src/data/` | 型別、目錄查詢（`depthOf`、`revealOf`）、代號鍵 |
| `src/logic/` | 不碰 3D 的純函式：分層透明度、亮起解析、搜尋 |
| `src/scene/` | three.js：載入、外觀、點選、鏡頭 |
| `src/ui/` | 滑桿、搜尋、資訊卡、亮起清單、錯誤訊息 |
| `src/main.ts`、`src/controller.ts` | 把以上接起來 |
| `tools/` | 匯出、壓縮、驗證、稽核、代號清單產生器 |
| `tests/` | 單元測試 |
| `docs/` | 代號清單、驗收報告、素材盤點、設計與計畫 |

## 部署到 GitHub Pages

網站會自動發佈到 https://jorbioinfo.github.io/muscle-atlas/ ，用手機也能打開分析連結。

- 每次推送到 `main`，或在 Actions 頁面手動執行 `workflow_dispatch`，`.github/workflows/pages.yml` 就會：安裝套件、跑測試、用 `ATLAS_BASE=/muscle-atlas/` 建置，再把 `dist/` 發佈出去。
- 本機不用設定，`npm run dev` 與 `npm run build` 仍然使用 `/`。要在本機試子路徑，可執行 `ATLAS_BASE=/muscle-atlas/ npm run build`，再用 `npx vite preview --base /muscle-atlas/ --port 4173 --strictPort`。
- 工作流程不需要任何密鑰。
- 第一次使用前，擁有者要到 GitHub 的 Settings → Pages，把 Source 選成 **GitHub Actions**，只需做一次。
- `bot/` 不會進入網站的建置結果。

## 授權

- `public/models/body.glb` 是 Z-Anatomy 模型的衍生作品（只匯出肌肉與骨骼、合併材質、節點改名、meshopt 壓縮），依 **CC BY-SA 4.0** 授權。
- 出處：**Z-Anatomy – The libre 3D atlas of anatomy**（CC BY-SA 4.0）；**BodyParts3D**，© The Database Center for Life Science（DBCLS），CC BY-SA 2.1 Japan。完整的出處與授權說明見 [LICENSE-ASSETS.md](LICENSE-ASSETS.md)。
- 放鬆內容是一般保健資訊，不是醫療建議。
