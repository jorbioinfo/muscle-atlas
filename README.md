# 肌肉圖譜

3D 全身肌肉圖譜網站。可以轉動模型，用滑桿由淺到深一層層剝開肌肉；點一條肌肉，就看到它的中文名、英文學名、動作和放鬆方式。也可以用一份 JSON 或一個連結讓指定的肌肉亮起來，Telegram 攀岩影片分析機器人傳來的就是這種連結（見「用 Telegram 分析攀岩影片」）。

網站可以在自己電腦上執行，也公開發佈在 GitHub Pages：https://jorbioinfo.github.io/muscle-atlas/ ，手機也能開（見「部署到 GitHub Pages」）。網站只是靜態網頁，沒有帳號，也不用登入。分析機器人只在你自己的 Mac 上執行。放鬆內容是一般保健資訊，不是醫療建議。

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
- **手機**：資訊卡和亮起清單放在畫面下方的面板裡，點面板最上面那一條（有箭頭的那條）就能打開或收合。面板打開時會蓋住分層滑桿：要用滑桿，先把面板收合。

## 亮起檔

讓指定的肌肉依強度亮起（暖黃 → 橘 → 紅）並列出放鬆方式。Telegram 分析機器人傳來的連結，就是把一份這種內容放進網址（見下面的 `#h=`）。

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

## 逐段攀岩分析

- 用「看示範分析」開啟抱石（`?demo=stohr`）或上方確保（`?demo=toprope`）。影片播到每段的關鍵畫面時停格，畫面讓位給 3D 人體，顯示這段推估用到的肌肉。選「信心」可查看本段完整清單。結果顯示各肌肉整段的最高信心與建議先放鬆的部位。依畫面推估，不是量測。
- 時間軸包含影片播放、停格、辨識與畫面切換。拖曳可暫停並前後查看，空白鍵播放或暫停，左右方向鍵每次移動半秒，Shift 加方向鍵可跳到前一段或下一段的關鍵畫面。Home／End 到開頭或結果。「自由探索」回到一般亮起圖。
- 亮起資料可加 `timeline`（`duration` 為秒，最長一小時；`segments` 最多 60 段，依時間排序且不重疊）。每段有 `t0`、`t1`、選填的關鍵時間 `at`、`label`、`note` 與 `targets`。`at` 缺漏或超出該段時使用中點。`targets` 的 0 到 1 是肌肉有參與的信心。資料也可加 `summary`、`confidence`（整體把握度為高／中／低，另附 `reason`）和 `priorities`（最多 5 筆 `key` 和 `reason`）。
- 網站只會從 `?demo=` 載入 `public/demo/` 裡的 MP4。示範檔的 `video` 包含 `file`、`duration`、`width`、`height`、`credit` 和選填的 Wikimedia Commons `source`。一般亮起檔和連結可用「加入影片同步播放」選擇或拖入本機影片，影片留在瀏覽器內。
- 分享連結可攜帶 `timeline`、`summary`、`confidence` 與 `priorities`。有有效時間軸且至少一條肌肉可亮起時，可選「觀看逐段分析」。尚未加入影片時，各段以簡短標題代替影片播放。
- 影片出處均為 Wikimedia Commons。`stohr` 為 [Shev123 的抱石影片](https://commons.wikimedia.org/wiki/File:Anna_Stohr_JMM_2013_Annecy_Bloc.webm)，授權 CC0。`toprope` 為 [Wing 的上方確保影片](https://commons.wikimedia.org/wiki/File:Indoor_Top_Rope_Climbing_on_a_UIAA_Grade_6-_rout_in_Neoliet_Essen.webmhd.webm)，授權 CC BY-SA 3.0。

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
| `bot/` | Telegram 分析機器人（見「用 Telegram 分析攀岩影片」）；`bot/config.example.json` 是設定檔範本 |
| `tests/` | 單元測試 |
| `docs/` | 代號清單、驗收報告、素材盤點、設計與計畫 |

## 部署到 GitHub Pages

網站會自動發佈到 https://jorbioinfo.github.io/muscle-atlas/ ，用手機也能打開分析連結。

- 每次推送到 `main`，或在 Actions 頁面手動執行 `workflow_dispatch`，`.github/workflows/pages.yml` 就會：安裝套件、跑測試、用 `ATLAS_BASE=/muscle-atlas/` 建置，再把 `dist/` 發佈出去。
- 本機不用設定，`npm run dev` 與 `npm run build` 仍然使用 `/`。要在本機試子路徑，可執行 `ATLAS_BASE=/muscle-atlas/ npm run build`，再用 `npx vite preview --base /muscle-atlas/ --port 4173 --strictPort`。
- 工作流程不需要任何密鑰。
- 第一次使用前，擁有者要到 GitHub 的 Settings → Pages，把 Source 選成 **GitHub Actions**，只需做一次。
- `bot/` 不會進入網站的建置結果。

## 用 Telegram 分析攀岩影片

在手機的 Telegram 把攀岩影片傳給自己的機器人，大約一兩分鐘後會收到一段中文說明（看到的動作、建議先放鬆哪幾條肌肉和原因），和一個連結：點開就是這個網站，出力最多的肌肉會亮起來。機器人跑在你的 Mac 上，影片由 Claude 看畫面推估。

**先知道的限制**

- 這是**依畫面推估，不是量測**。拍得越清楚、人在畫面裡越大，結果越可信；每次回覆都會附上可信度。
- 影片檔案最多 **20 MB**（Telegram 給機器人下載的上限）。太大時請剪短，或在手機上降低畫質再傳。超過三分鐘的影片，取樣畫面間隔比較大，細節可能漏掉。
- **Mac 要開著、沒有睡眠、有連網**，機器人才會回覆。Mac 睡著時傳的影片，Telegram 會先幫你保留（最多約一天），Mac 醒來後才處理。
- 每天最多分析 20 次（可以在設定檔改），用完當天就不再分析，避免費用失控。
- 需要 Node.js 24（見上面「啟動」，`npm ci` 要先做過）和 ffmpeg。還沒有 ffmpeg 的話，用 Homebrew 安裝：`brew install ffmpeg`。

### 1. 跟 BotFather 建立機器人

1. 在手機的 Telegram 搜尋 **@BotFather**（名字旁邊有藍色勾勾的那個），點進去按「開始」。
2. 傳 `/newbot`。
3. 它會問機器人要叫什麼名字：隨便取，例如「我的攀岩分析」。
4. 再問帳號名稱：必須是英文、數字或底線，而且結尾是 `bot`，例如 `my_climb_muscle_bot`。被別人用過就換一個。
5. 成功後，BotFather 會傳來一段訊息，裡面有一長串由數字、冒號和英文字母組成的「權杖」（token）。**這串就是機器人的鑰匙**，等一下要貼進設定檔。不要截圖分享，也不要貼到任何聊天室。

### 2. 取得 Anthropic API 金鑰

1. 到 Anthropic 主控台（console.anthropic.com）登入，在 **API Keys** 頁面建立一把新的金鑰，複製起來（只會顯示一次）。
2. 建議同時在主控台的帳務設定裡設一個每月花費上限，多一層保險。

### 3. 建立設定檔

設定檔放在你的家目錄 `~/.muscle-atlas-bot/config.json`，**不在專案資料夾裡**，所以不會被 git 收進去。在專案資料夾的終端機執行：

```sh
mkdir -p ~/.muscle-atlas-bot
chmod 700 ~/.muscle-atlas-bot
cp -n bot/config.example.json ~/.muscle-atlas-bot/config.json
chmod 600 ~/.muscle-atlas-bot/config.json
nano ~/.muscle-atlas-bot/config.json
```

`cp -n` 不會覆蓋已經存在的設定檔：之後不小心重做這一步，也不會把填好的權杖和金鑰洗掉（Anthropic 的金鑰只在建立時顯示一次）。`chmod 600` 讓這個檔案只有你自己能讀寫；權限太寬鬆時，機器人會拒絕啟動並告訴你要執行哪一行。

在 nano 裡：用方向鍵移動，把引號中間的說明文字刪掉，換成你的內容（⌘V 貼上），**引號要留著**。改完按 Ctrl+O 再按 Enter 存檔，按 Ctrl+X 離開。不要用「文字編輯」App 改，它可能把引號換成彎引號，檔案就讀不了。

| 欄位 | 要填什麼 |
|---|---|
| `telegramToken` | BotFather 給你的那一長串權杖 |
| `anthropicApiKey` | 剛才在 Anthropic 主控台複製的金鑰 |
| `allowedUserId` | 先保持 `null`，下一步會找出你的編號再填 |
| `siteUrl` | 分析連結要開的網站，平常不用改（只能是網站本身的網址，不能有 `?` 或 `#`） |
| `model` | 分析用的 Claude 模型，預設 `claude-opus-5-5` |
| `effort` | 模型思考的力道：`low`、`medium`、`high`（預設）、`xhigh`、`max` |
| `maxFrames` | 每段影片最多取幾張畫面，預設 40 |
| `frameLongSide` | 每張畫面長邊縮到幾像素，預設 768 |
| `dailyLimit` | 每天最多分析幾次，預設 20 |
| `maxVideoBytes` | 影片大小上限（位元組），預設也是最大值 20 MB |

除了前兩項，其他欄位刪掉也可以，會用預設值。欄位名稱打錯（例如把 `dailyLimit` 打成 `daily_limit`）時，機器人會拒絕啟動並告訴你是哪一項，不會默默改用預設值。

### 4. 找出你的 Telegram 編號（配對）

機器人只回覆一個人：你。所以要先告訴它你的 Telegram 編號。

1. `allowedUserId` 保持 `null`，在專案資料夾執行 `npm run bot`。終端機會說「目前是配對模式」。
2. 用手機在 Telegram 打開你的機器人（搜尋剛才取的帳號名稱），按「開始」或傳 `/start`。**機器人不會回你，這是正常的**：配對模式下它不回覆任何人。
3. 終端機會出現一行像 `[14:32:05] 你的 Telegram 編號：` 加上一串數字，前面是這台 Mac 的時間。你傳出 `/start` 之後，應該**剛好只出現一行**，時間也對得上：記下這串數字。
   **如果出現不只一個編號**，可能剛好有別人也在傳訊息給你的機器人。哪一個都不要用：按 Ctrl+C 停掉機器人，再從第 1 步重新配對一次。填錯編號，就等於讓別人用你的 Anthropic 額度。
4. 在終端機按 Ctrl+C 停掉機器人。
5. 再用 `nano ~/.muscle-atlas-bot/config.json` 把 `null` 換成那串數字，**數字不加引號**，例如 `"allowedUserId": 123456789,`（換成你自己的）。存檔。

### 5. 檢查設定

```sh
npm run bot:check
```

它會檢查設定檔、ffmpeg，並連到 Telegram 確認權杖能用，但不會開始收訊息，也不會呼叫 Claude（不花錢）。看到「設定正確」就好了；不對的話，它會用中文說哪一項要改。

### 6. 啟動

```sh
npm run bot
```

終端機開著它就一直在跑。現在用手機把攀岩影片傳給機器人試試看（可以附上一句說明，例如「左手先上」，會一起給 Claude 參考）。要停止就按 Ctrl+C。

### 7. 開機自動啟動（launchd）

不想每次開終端機，可以讓 Mac 登入後自動在背景啟動。

**第一步：先把專案資料夾搬出「桌面」、「文件」和「下載」。** macOS 的隱私保護通常不讓背景執行的程式讀這三個資料夾。專案留在那裡（例如 `~/Desktop/muscle-atlas`）的話，機器人在背景會一直啟動失敗，傳影片也不會有回覆。先停掉第 6 步在終端機跑的機器人（Ctrl+C），再把資料夾搬到家目錄底下，並在新位置重新安裝套件：

```sh
mv ~/Desktop/muscle-atlas ~/muscle-atlas   # 前面換成你的專案資料夾現在的位置
cd ~/muscle-atlas
npm ci
```

**第二步：在新位置安裝。**

```sh
bash bot/install-launchd.sh
```

這個指令只會寫好一個設定檔 `~/Library/LaunchAgents/com.muscle-atlas.bot.plist`（裡面只有路徑，沒有權杖或金鑰），然後印出接下來要執行的 `launchctl` 指令。**請照著它印出來的指令自己執行**，它不會幫你執行，也不需要 sudo。專案還在這三個資料夾裡時，它會先印一段「注意」提醒你。

**第三步：啟動後看一次紀錄檔。**

```sh
tail -n 20 ~/.muscle-atlas-bot/launchd.log
```

背景執行的機器人只要停掉，就會被自動重新啟動（最多每 30 秒一次）。所以設定檔有錯、或資料夾讀不到時，同一個錯誤會每 30 秒重複出現一次，機器人也一直沒在收訊息。照錯誤訊息修好後，用安裝時印出的指令重新啟動它：`launchctl kickstart -k "gui/$(id -u)/com.muscle-atlas.bot"`；或先讓它停下來：`launchctl bootout "gui/$(id -u)/com.muscle-atlas.bot"`。

- **不想搬資料夾的另一個做法**：到「系統設定 → 隱私權與安全性 → 檔案與資料夾」允許 node 讀取那個資料夾。缺點是清單裡不一定看得到 node，而且一旦允許，這台 Mac 上任何用 node 執行的程式都能讀那個資料夾。不要為了這個打開「完整磁碟取用權限」。
- 同時只能有一個機器人在收訊息。背景的在跑時，又在終端機執行 `npm run bot`，後來的那個會說「已經有另一個機器人在執行」然後結束（反過來也一樣：終端機的還開著時，背景的會每 30 秒在 `launchd.log` 記一次這句話）。
- 改了設定檔之後要讓它重新讀取：`launchctl kickstart -k "gui/$(id -u)/com.muscle-atlas.bot"`。
- 把專案資料夾搬到別的地方，或重新安裝 Node.js 之後，要再執行一次 `bash bot/install-launchd.sh`。

### 8. 停止

- 在終端機執行的：按 Ctrl+C。
- 背景執行的：`launchctl bootout "gui/$(id -u)/com.muscle-atlas.bot"`。這只停到下次登入；不想再自動啟動，再執行 `bash bot/install-launchd.sh --uninstall`。

### 9. 紀錄放在哪裡

都在 `~/.muscle-atlas-bot/`，只有你自己的帳號能讀：

| 檔案 | 內容 |
|---|---|
| `bot.log` | 機器人的紀錄：收到什麼、成功或失敗的原因。權杖和金鑰一律顯示為「[已隱藏]」，不記錄你附的說明文字 |
| `launchd.log` | 背景執行時的輸出 |
| `history/` | 每次分析一個檔案：時間、標題、說明、亮起的肌肉、建議先放鬆的肌肉、可信度、token 數、估計費用、模型，以及 `delivered`（結果有沒有送到 Telegram；送不出去時是 `false`，付過費的結果仍留在這裡）。沒有影片、沒有畫面、沒有你附的說明 |
| `state.json` | 收到第幾則訊息、今天分析了幾次。如果紀錄說它損毀，刪掉它就會恢復 |
| `bot.lock` | 機器人執行中才有，記錄是哪一個程式在跑，避免同時跑兩個。正常停止時會自動刪掉；當機留下的，下次啟動時會自動接手 |

### 10. 費用與換模型

- 費用由 Anthropic 依 token 數向你的帳號收取。每次分析的估計值記在 `history/` 檔案的 `estimatedCostUsd`（美元），是用公開單價推算的**估計**，實際金額以 Anthropic 主控台為準。
- 一段影片通常只呼叫 Claude 一次。最壞的情況：回覆格式不對會再問一次，每一次呼叫遇到網路問題或逾時也會自動再試一次，所以一段影片最多可能收到 **4 次**呼叫的費用。
- 預設的 `claude-opus-5-5`（和 `claude-sonnet-5-5`）在模型拒絕回答時，Anthropic 可能自動改用備援模型回答；那一次依備援模型自己的單價收費。
- 真正擋住費用的是 Anthropic 主控台的**每月花費上限**（第 2 步）：請一定要設。`dailyLimit` 只限制每天的次數。
- 想省錢：把設定檔的 `model` 改成 `claude-sonnet-5-5`（比較便宜）或 `claude-haiku-5-5`（最便宜，但看得比較粗），或把 `effort` 調低、`maxFrames` 調少。改完重新啟動機器人。
- `dailyLimit` 是每天的次數上限；沒用完的次數不會累積到隔天。還沒送去給 Claude 就失敗的（例如影片下載失敗、畫面取不出來），不算一次。

### 11. 隱私

- 每段影片取出的縮小畫面（預設最多 40 張，設定檔的 `maxFrames` 可以改成 8 到 100 張），和你附的說明，會傳到 Anthropic 的 API 做分析。
- 影片和畫面只暫存在這台 Mac，每次分析完（不管成功或失敗）都會刪掉。就算機器人當掉或被強制結束，下次啟動時也會把上次留下的暫存資料夾刪掉。
- 你傳的影片和機器人的回覆，會一直留在 Telegram 的聊天紀錄裡（存在 Telegram 那邊），機器人刪不掉。不想留著的話，請在 Telegram 裡自己刪除那幾則訊息。
- 分析連結裡只有肌肉代號、強度和一個標題，沒有影片、沒有畫面、沒有你的名字。連結 `#` 後面的內容不會傳到網站的伺服器，但你把連結傳給誰，誰就看得到這些內容。

### 12. 安全須知

- **設定檔裡有權杖和金鑰，絕對不要上傳、分享或傳給別人**，也不要把它複製到專案資料夾裡。這個專案是公開的。
- **權杖外流時**（例如不小心貼到群組或截圖給人）：到 BotFather 傳 `/revoke`，選你的機器人，它會作廢舊權杖並給你一組新的。把新的貼進設定檔，再重新啟動。
- **金鑰外流時**：到 Anthropic 主控台的 API Keys 頁面刪除那把金鑰，再建一把新的貼進設定檔。
- Telegram 上任何人都找得到你的機器人、也能傳訊息給它，但它只回覆 `allowedUserId` 那個帳號的私訊。其他人傳的東西不會被下載、不會送去分析、也不會收到任何回覆，紀錄裡只留下對方的編號。
- 把機器人加進群組也沒有用：它只在你和它的一對一聊天裡回覆。

## 授權

- `public/models/body.glb` 是 Z-Anatomy 模型的衍生作品（只匯出肌肉與骨骼、合併材質、節點改名、meshopt 壓縮），依 **CC BY-SA 4.0** 授權。
- 出處：**Z-Anatomy – The libre 3D atlas of anatomy**（CC BY-SA 4.0）；**BodyParts3D**，© The Database Center for Life Science（DBCLS），CC BY-SA 2.1 Japan。完整的出處與授權說明見 [LICENSE-ASSETS.md](LICENSE-ASSETS.md)。
- 放鬆內容是一般保健資訊，不是醫療建議。
