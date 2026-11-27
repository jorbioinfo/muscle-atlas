# Z-Anatomy 素材盤點結果（Task 1）

> 後續任務以本文件為準。所有數字都來自 `assets-src/inventory.json`（由 `tools/inspect_blend.py` 產出，不進版控）與對 `TA2.csv` 的解析。標「未驗證」的項目是推論，沒有用畫面或匯出實測確認。
> 盤點日期：2026-11-28。

## 1. 下載來源、大小、授權

| 檔案 | 來源 URL | 大小（bytes） | SHA-256 |
|---|---|---|---|
| `Z-Anatomy.zip` | https://raw.githubusercontent.com/Z-Anatomy/Models-of-human-anatomy/master/Z-Anatomy.zip | 86,734,957（與預期相符） | `e029688545627bd0214b269e1063143abb580aad72b2c2445d6d8a9a0d9da736` |
| `TA2.csv` | https://raw.githubusercontent.com/Z-Anatomy/Models-of-human-anatomy/master/TA2.csv | 1,510,396（與預期相符） | `0f9092a328b27dcd15d696d9f9a4087deb229a1aad21b75876657622de835974` |
| `License.txt` | https://raw.githubusercontent.com/Z-Anatomy/Models-of-human-anatomy/master/License.txt | 2,754 | `196b66b56551a862e59872f7cdb70e6d9a6ad84e9105962fca8ec28c14e97520` |

- raw.githubusercontent.com 直接回傳真實檔案（zip 開頭為 `PK`），不是 Git LFS 指標檔，所以沒有用到 media.githubusercontent.com。
- 存放位置：`assets-src/download/`；解壓到 `assets-src/extracted/Z-Anatomy/`。

壓縮檔內容（7 項）：

| 檔案 | 大小 |
|---|---|
| `Startup.blend` | 306,838,281 bytes（約 293 MiB；檔頭 `BLENDER-v305`，檔案記錄版本 3.5.10） |
| `Anatomy-shortcuts.py` | 299,242 —— **未執行** |
| `__init__.py` | 61,600 —— **未執行**（Blender add-on） |
| `Anatomy_Bright.xml`、`Anatomy_Dark.xml` | 佈景主題 |
| `splash.png` | 啟動畫面 |

**授權（License.txt 摘要）：**
- Z-Anatomy 的所有程式與內容採 **CC BY-SA 4.0**：可自由使用、再散佈、製作衍生作品，但要依指定方式標示出處，衍生作品也必須用同一授權。
- 要求的出處標示：模型是「BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan」與「Z-Anatomy - The libre 3D atlas of anatomy - CC-BY-SA 4.0」；定義文字來自「Wikipedia - CC-BY-SA 3.0」。
- **第三方授權注意事項：** License.txt 列出的參考／改作模型中，有兩個是**非商業**授權：「Anatomy of the Inner Ear – University of Dundee – **CC-BY-NC-SA 4.0**」與「Kidney – Lissie Cowley – **CC-BY-NC 4.0**」。另有「Cranial Nerves and Foramina – University of Dundee – CC-BY 4.0」，以及沒寫授權的「Brainder」與「White matter」（University of Washington）。這些都是內耳、腎臟、腦、神經的模型，**不在肌肉或骨骼集合裡**；只要輸出時只帶肌肉與骨骼，就碰不到這些 NC 條款（依物件名稱與集合判斷，沒有逐一追查網格的來源）。
- 作者：Kousaku OKUBO（BodyParts3D）、Gauthier KERVYN、Marcin ZIELINSKI、Lluis VINENT 與多位譯者。檢視器裡要放出處標示，並以 CC BY-SA 4.0 授權衍生的 glb。

## 2. Blender 開啟情形與記憶體

- 使用版本：**Blender 5.3.0**（`brew install --cask blender`，build 2026-11-10，hash 02f0899d78e3），macOS arm64。
- 指令：
  ```
  /usr/bin/time -l /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --disable-autoexec assets-src/extracted/Z-Anatomy/Startup.blend \
    --python-exit-code 1 --python tools/inspect_blend.py -- assets-src/inventory.json
  ```
- 這個 3.5 版的檔案用 5.3 **可以正常開啟**，不需要其他 Blender 版本。載入時的警告（都屬於介面或依賴關係層級，與幾何資料無關）：
  - `WARNING Region type 5 missing in space type "Text"`、`Region type 9 missing in space type "Userpref"`（×2）：舊版 UI 區塊被移除。
  - `WARNING Dependency cycle detected`（1 個）：`Oesophagus` 曲線與 `Oesophagus-profile` 之間的循環依賴，屬於消化系統，與肌肉和骨骼無關。
  - `scripts disabled for ".../Startup.blend", skipping 'z-anatomy.py'`：檔案內嵌的自動執行腳本已被 `--disable-autoexec` 擋下。檔內另有 `ListCreator.py`、`text_list` 等文字區塊，也都沒有執行。
- **記憶體峰值：** 5 次執行（含 2 次因腳本錯誤中途結束的除錯執行）的 maximum resident set size 介於 **1.97–2.37 GB**，peak memory footprint 介於 **2.07–2.12 GB**。最後一次完整執行：RSS 2,368,421,888 bytes、footprint 2,078,722,736 bytes、實際耗時 11.5 秒（腳本本身約 9.5 秒）。**遠低於 8 GB 警戒線。** 每次執行後 Blender 都正常結束（`pgrep` 沒有殘留程序）。
- 磁碟用量：整個專案 411 MB（幾乎全在 `assets-src/`）。

## 3. 場景與集合結構

- 只有 1 個場景（`Scene`）。物件共 7,184 個：MESH 4,569、FONT 1,660、CURVE 951、LIGHT 3、CAMERA 1。集合 1,944 個，網格資料區塊 2,910 個，材質 188 個，文字區塊 3,839 個（多為 Wikipedia 定義文），沒有骨架（armature）也沒有動作（action）。所有集合都有連進場景，每個集合只出現在一條路徑上。

**頂層集合（scene collection 的子集合）**，「直接」指直接連在該集合的物件：

| 集合 | 直接物件 | 型別 | 子集合 |
|---|---|---|---|
| `1: Skeletal system` | 2,218 | MESH 1,244 / FONT 974 | 無（扁平） |
| `2: Muscular insertions` | 705 | MESH 705 | 無 |
| `3: Joints` | 593 | MESH 480 / FONT 113 | 無 |
| `4: Muscular system` | 894 | MESH 789 / FONT 105 | 無（扁平） |
| `5: Cardiovascular system` | 757 | CURVE 654 / MESH 60 / FONT 43 | 無 |
| `6: Lymphoid organs` | 276 | MESH 220 / FONT 56 | 無 |
| `7: Nervous system & Sense organs` | 842 | MESH 460 / CURVE 249 / FONT 133 | 無 |
| `8: Visceral systems` | 479 | MESH 254 / FONT 181 / CURVE 44 | 無 |
| `9: Regions of human body` | 343 | MESH 299 / FONT 44 | 無 |
| `Reference lines, reference planes, movements` | 54 | MESH 52 / FONT 2 | 無 |
| `Cross section planes` | 3 | MESH 3 | 無 |
| `Bonus collection` | 1,604 直接 / 5,559 遞迴 | MESH 918 / FONT 686 | 9 |

`1:`–`9:` 這幾個頂層集合都是扁平的「系統」集合。`Bonus collection` 底下是**同一批物件**的另一套分類（物件同時連在多個集合）：

- `Bonus collection/Muscular system`（遞迴 806 個，其中 803 個也在 `4: Muscular system`，多出的 3 個是燈光 `LIGHT-1..3`）
  - `.../Muscles`：509 個 MESH —— **肌肉物件以這個集合為準**
  - `.../Superficial muscles`：120 個 MESH（98 個肌肉 + 22 個筋膜）
  - `.../Fascia`：57 個（56 MESH）
  - `.../Tendon sheaths`：41 個（38 MESH + 3 LIGHT）
  - `.../Bursae`：78 個 MESH
  - 部位子集合，例如 `.../Muscular system of upper limb/Muscles of upper limb`（131 個）、`.../Muscles of upper limb/Anterior compartment of forearm`（25 個）、`.../Dorsal part of muscular system/Hypaxial muscles of back/Trapezius muscle`（7 個）等。很多子集合是空的，分類並不完整。
- `Bonus collection/Skeletal system`（遞迴 1,293 個）：`Axial skeleton`、`Appendicular skeleton`、`Cranium`、`Vertebral column`、`Thoracic skeleton`、`Bones of upper limb`、`Bones of lower limb`、`Cartilages` 等 15 個子集合。
- 其他橫向分類集合也同時套在肌肉物件上，例如 `Trunk`、`Head`、`Neck`、`Back`、`Right upper limb`、`Left upper limb`、`Right lower limb`、`Left lower limb`、`Sciatic nerve`（看起來是區域或神經支配的分組，未驗證用途）。

**完整路徑：**
- 肌肉：`4: Muscular system`（扁平），以及 `Bonus collection/Muscular system/Muscles`（509 個 MESH）。
- 骨骼：`1: Skeletal system`（扁平），以及 `Bonus collection/Skeletal system/...`。

## 4. 物件命名規則

名稱是 **TA2 英文名稱 + 後綴**。後綴代表物件的種類或左右：

| 後綴 | 型別 | 意義（由內容判斷） |
|---|---|---|
| `.l` / `.r` | MESH / CURVE | 實際幾何，左側／右側 |
| （無後綴） | MESH | 正中、不分左右的結構，例如 `Diaphragm`、`Linea alba`、`Sacrum`、`Mandible` |
| `.g` | FONT（少數為 MESH） | 分組標題文字，同時是子物件的父物件，例如 `Trapezius muscle.g`、`Rotator cuff muscles.g`。文字內容是大寫名稱，例如 `ABDOMINAL PART OF MUSCULAR SYSTEM` |
| `.j` | MESH，0 面 | 標籤或群組的錨點輔助物件（1,228 個，其中 1,227 個是 0 面）。**輸出時要排除** |
| `.t` / `.s` | FONT | 骨骼上的結構標籤文字（`.t` 786 個、`.s` 343 個） |
| `.i` | MESH，0 面 | `.s` 標籤的輔助點（344 個，掛 HOOK 修改器） |
| `.ol` / `.or` / `.el` / `.er`，以及 `.e1l`、`.o2r` 等 | MESH | `2: Muscular insertions` 裡的肌肉起點（o）與止點（e）附著區，數字是第幾個附著區，最後一個字母是左右。例如 `Flexor digitorum superficialis.e2l`，父物件是對應的骨頭 |

- 括號名稱，例如 `(Adductor minimus).l`，與 TA2 的寫法一致，代表**非恆常／變異**結構。TA2.csv 裡也是帶括號的同一字串。

**肌肉物件的真實例子**（`Bonus collection/Muscular system/Muscles`）：
`Latissimus dorsi muscle.l`、`Latissimus dorsi muscle.r`、`Flexor digitorum profundus.l`、`Brachialis muscle.r`、`Brachioradialis muscle.l`、`Supraspinatus muscle.r`、`Rhomboid major muscle.l`、`Long head of triceps brachii.r`、`Humeral head of extensor carpi ulnaris.r`、`Adductor magnus.r`、`Temporalis muscle.r`、`Orbicularis oris muscle.r`、`(Adductor minimus).l`、`Diaphragm`。

**左右怎麼編碼：**
- 名稱後綴 `.l`／`.r` 就是左右的依據。
- 左右兩個物件**共用同一個網格資料區塊**（資料名稱沒有後綴，例如 `Latissimus dorsi muscle`，users = 2）。鏡像靠物件的 **`delta_scale = (-1, 1, 1)`**：肌肉一律放在 `.l` 上，`.r` 是 `(1, 1, 1)`。所以 `.l` 的 `matrix_world` 行列式是 −1。
- 座標驗證：252/252 個 `.l` 肌肉的世界邊界框中心 x > 0，253/253 個 `.r` 的中心 x < 0；骨骼 118/118 個 `.l` 在 +X，118/118 個 `.r` 在 −X。
- 骨骼的鏡像方式不一致，有 7 個物件的行列式正負號與左右對不上，也有 `delta_scale` 為 2.58 或 10 的物件。**判斷左右請看名稱後綴，不要看 delta_scale 或行列式。**
- 命名瑕疵（1 個）：`Iliocostalis colli muscle`（沒有後綴）其實是左側（delta_scale x = −1，位於 +X），與 `Iliocostalis colli muscle.r` 共用網格。後續要把它當成 `.l` 處理。

**肌腹以外的組織怎麼區分：**
- 筋膜、腱鞘、滑液囊是獨立物件，分別放在 `Bonus collection/Muscular system/` 的 `Fascia`（56 MESH）、`Tendon sheaths`（38 MESH）、`Bursae`（78 MESH）。它們**不在 `Muscles` 集合裡**，但都在 `4: Muscular system`。
- `Muscles` 集合裡仍有 **24 個名稱（47 個物件）不是肌腹**：`Calcaneal tendon`、`Common tendinous ring`、`Epicranial aponeurosis`、`Extensor retinaculum of wrist`、`Flexor retinaculum of ankle`、`Flexor retinaculum of wrist`、`Iliotibial tract`、`Inferior extensor retinaculum of ankle`、`Inferior fibular retinaculum`、`Inferior tarsus`、`Inguinal ligament`、`Intermediate tendon of digastric muscle`、`Lateral patellar retinaculum`、`Linea alba`、`Medial patellar retinaculum`、`Plantar aponeurosis`、`Superficial transverse metacarpal ligament`、`Superficial transverse metatarsal ligament`、`Superior extensor retinaculum of ankle`、`Superior fibular retinaculum`、`Superior tarsus`、`Tendinous arch of levator ani`、`Tendon of extensor digitorum longus`、`Trochlea of superior oblique muscle`。可以用名稱關鍵字（tendon、tendinous、retinaculum、aponeurosis、ligament、tract、tarsus、trochlea、linea alba）篩掉。扣除後，真正的肌肉（或肌肉的頭、部）是 **232 個名稱、462 個物件**。
- **肌腱和肌腹在同一個網格裡，用材質槽區分：** 486/509 個肌肉物件有名為 `Tendon` 的材質槽，另一個槽是功能分色材質，例如 `Flexion fingers`、`Adductor`、`External rotation`。`Muscles` 集合總面數 1,959,648 中，有 441,697 個三角形分配到 `Tendon` 材質。部分物件雖有 `Tendon` 槽但沒有任何面用它，例如 `Supraspinatus muscle`、`Serratus anterior muscle`。
- 標籤：`4: Muscular system` 裡的 FONT 只有 105 個 `.g` 群組標題，**肌肉本身沒有個別標籤物件**，肌肉名稱只能從物件名取得。

**一條肌肉拆成多個物件**：拆成頭、部、腹時，物件名稱是 `<X> head|part|belly of <肌肉>`。目前有 24 條肌肉這樣拆，例如：
- 斜方肌 → `Descending part of trapezius muscle`、`Transverse part of trapezius muscle`、`Ascending part of trapezius muscle`（父物件 `Trapezius muscle.g`）
- 三角肌 → `Clavicular`／`Acromial`／`Scapular spinal part of deltoid muscle`（父物件 `Deltoid muscle.g`）
- 胸大肌 → `Clavicular head`、`Sternocostal head`、`(Abdominal part) of pectoralis major muscle`
- 肱二頭肌、肱三頭肌、股二頭肌、腓腸肌、旋前圓肌、尺側伸腕肌、尺側屈腕肌、咬肌、二腹肌（`Anterior/Posterior belly`，外加 `Intermediate tendon`）等
- 屈指淺肌 → `Humero-ulnar head of flexor digitorum superficialis`、`Radial head of flexor digitorum superficialis`。**注意：** 這兩個頭沒有自己的 `.g` 群組，父物件是 `Superficial part of anterior compartment of forearm.g`，只能用名稱規則合併。

另有網格掛在網格之下的情形：`(Adductor minimus)` 掛在 `Adductor magnus`、`Iliotibial tract` 掛在 `Tensor fasciae latae`、`Inguinal ligament` 掛在 `External abdominal oblique muscle`、`Tendon of extensor digitorum longus` 掛在 `Extensor digitorum longus`、`Extensor retinaculum of wrist` 掛在 `Antebrachial fascia`。

## 5. 標準編號（FMA / TA2）

- **物件和網格上都沒有標準編號。** 物件的自訂屬性只有 add-on 留下的設定：`Cross-section-X/Y/Z(-inverse)`、`comic_shader`、`key_color`、`muscle_color`、`M3`、`SheetGenerator`、`hops`、`MeasureItArchProps`、`background`、`theme`、`BIMObjectProperties`、`BoolTool*` 等。網格的自訂屬性只有 `BIMMeshProperties`（156 個）和 `arm_cached`（3 個）。FMA 或 TA2 編號一個都沒有。
- 文字區塊（3,839 個）大多以結構名稱命名，內容是 Wikipedia 定義。以 `FMA\d+`、`A\d\d.\d+.\d+` 等樣式搜尋，沒有找到編號，只在少數文字裡出現「TA2」這個詞。256 個肌肉基底名稱中有 250 個有同名定義文字。
- **`TA2.csv` 的格式：** UTF-8 含 BOM，第 1 行是空行，第 2 行是表頭。**每一行整個被一對雙引號包住**，裡面用分號 `;` 分隔 8 欄：`TA2ID;English;Latin;Français;Español;Portugues;Italiano;Parsi`。資料共 7,298 筆，結尾有空行。TA2ID 大多是整數（最大 7228），少數是 `906*11` 這種帶星號的變體編號。不能直接用一般 CSV 讀法，要先剝掉外層引號再用 `;` 切開。
- **名稱可以對上：** 拿 `Muscles` 集合 509 個物件去掉 `.l/.r` 後的 256 個基底名稱（含括號），和 `English` 欄做不分大小寫的精確比對，**256/256 全部對上，而且沒有一個名稱對到多筆**。例如 `Latissimus dorsi muscle` → 2231、`Flexor digitorum profundus` → 2491、`Trapezius muscle` → 2226、`Flexor digitorum superficialis` → 2486（群組名稱也查得到）。

## 6. 深淺分層

- 唯一的分層資訊是 `Bonus collection/Muscular system/Superficial muscles` 這個集合（120 個物件：98 個肌肉加 22 個筋膜，共 60 個基底名稱），也就是只有「淺層」或「非淺層」兩級。沒有 deep、intermediate 之類的多級分層。
- 部分部位分組的名稱帶有深淺字樣，例如 `Superficial part of anterior compartment of forearm.g`、`Deep part of anterior compartment of forearm.g`、`Superficial gluteal muscles.g`、`Deep gluteal muscles.g`、`Superficial part of posterior compartment of leg.g`。但這只涵蓋部分部位，而且是父物件層級，不是一致的全身層級。**多級深淺要在後續的肌肉目錄裡自己定義。**
- 12 條重點肌肉中，被標為淺層的有：Brachioradialis、Latissimus dorsi、trapezius 三個部分。

## 7. 匯出需要注意的轉換

- **修改器**（`Muscles` 集合）：22 個物件有 `SOLIDIFY`（全是支持帶、腱膜、韌帶類），5 個有 `SUBSURF`（`Diaphragm`，以及髕骨支持帶上的 SOLIDIFY+SUBSURF）。12 條重點肌肉都沒有修改器。骨骼的 277 個實體網格中：32 個 `SUBSURF`（肋軟骨、月狀骨、豆狀骨、篩骨氣房、杓狀軟骨）、`Ethmoid bone` 有 6 個 `BOOLEAN`、`Xiphoid process` 有 1 個 `MIRROR`。851 個 `HOOK`（以及 1 個 SUBSURF）只掛在 0 面的 `.i/.j` 輔助物件上。輸出時要套用修改器，或至少處理 SOLIDIFY、MIRROR、BOOLEAN。
- **形狀鍵、頂點群組、約束：** 肌肉與骨骼都沒有。
- **父子關係與變換：** 509 個肌肉物件的本地 location 和 rotation 都是 0、scale 是 1，但它們的父物件（499 個是 FONT 的 `.g`，10 個是網格）帶有繞 X 軸 90° 的旋轉，而且 `matrix_parent_inverse` 不是單位矩陣（例如帶 0.333 或 0.667 的縮放和軸互換）。再加上 `delta_scale` 的 x 為 −1，**實際位置只能從 `matrix_world` 取得**。匯出時要在世界座標下烘焙變換（例如保留變換後解除父子關係，或確定匯出器會把父物件一起算進去）。FONT 父物件在 glTF 匯出時會怎麼處理，**未驗證**。
- **共用網格與負行列式：** 左右共用網格，`.l` 是負縮放。glTF 支援負縮放節點（three.js 會反轉面的繞向），但最好在 Task 2 實際檢查法線方向，**未驗證**。
- **可見性：** 509 個肌肉物件全都 `hide_render = True`（`hide_viewport` 是 False，`hide_get()` 是 False）。匯出器如果依照算圖可見性篩選，會把肌肉全部漏掉。骨骼 277 個中只有 6 個 `hide_render = True`。
- **方向與單位：** Z 軸朝上，正面朝 −Y（胸骨中心 y = −0.10，薦骨 y = +0.049），模型的左側在 +X。場景單位是 METRIC，scale_length 1.0，顯示單位為公分，但**座標值是公尺**：身體的 z 範圍 0.006–1.708，身高約 1.70 m；寬度約 ±0.33 m（到手指），前後約 −0.14 到 +0.13 m。glTF 匯出器預設會轉成 Y 軸朝上。
- **姿勢：** 站姿，雙臂下垂、略微外展，手在髖部高度（右手指尖約 x = −0.29、z = 0.70）。右前臂的橈骨在尺骨外側，與解剖姿勢（掌心朝前）相符；這是從座標推論，**畫面上未驗證**。

## 8. 面數

計算方式：每個多邊形的三角形數 = 頂點數 − 2，在修改器之前計算。

| 範圍 | 物件數 | 三角形 | 不重複網格的三角形（左右共用只算一次） |
|---|---|---|---|
| 肌肉（`Bonus collection/Muscular system/Muscles`） | 509 | **1,959,648** | 985,700 |
| 骨骼（`1: Skeletal system` 中面數 > 0 的實體網格，含軟骨，排除 `Skeletal system.g` 標題網格） | 277 | **598,529** | 374,898 |
| `4: Muscular system` 全部網格（含筋膜、腱鞘、滑液囊） | 789 | 2,138,247 | — |
| 　其中 Fascia / Tendon sheaths / Bursae | 56 / 38 / 78 | 149,869 / 8,320 / 19,080 | — |
| `2: Muscular insertions`（起止點附著區） | 705 | 63,843 | — |
| 整個檔案所有網格 | 4,569 | 4,099,477 | — |

`1: Skeletal system` 的 1,244 個 MESH = 277 個實體骨骼與軟骨 + 966 個 0 面輔助物件（`.i/.j`）+ 1 個 `Skeletal system.g`（450 面的標題網格，位於 x ≈ −0.5，不是骨頭）。

**整個檔案面數最多的 20 個物件：**

| 三角形 | 物件 | 集合 |
|---|---|---|
| 135,288 | White matter of telencephalon.l | 7: Nervous system |
| 135,288 | White matter of telencephalon.r | 7: Nervous system |
| 48,612 | Iliotibial tract.l | 4: Muscular system |
| 48,612 | Iliotibial tract.r | 4: Muscular system |
| 41,410 | External intercostal muscles.l | 4: Muscular system |
| 41,410 | External intercostal muscles.r | 4: Muscular system |
| 40,184 | Internal intercostal muscles.l | 4: Muscular system |
| 40,184 | Internal intercostal muscles.r | 4: Muscular system |
| 38,254 | Innermost intercostal muscles.l | 4: Muscular system |
| 38,254 | Innermost intercostal muscles.r | 4: Muscular system |
| 35,002 | Spinal dura | 7: Nervous system |
| 34,328 | Transversus abdominis muscle.l | 4: Muscular system |
| 34,328 | Transversus abdominis muscle.r | 4: Muscular system |
| 29,622 | External abdominal oblique muscle.l | 4: Muscular system |
| 29,622 | External abdominal oblique muscle.r | 4: Muscular system |
| 28,869 | Internal abdominal oblique muscle.l | 4: Muscular system |
| 28,869 | Internal abdominal oblique muscle.r | 4: Muscular system |
| 25,326 | Scapula.l | 1: Skeletal system |
| 25,326 | Scapula.r | 1: Skeletal system |
| 25,240 | Serratus anterior muscle.l（.r 同為 25,240） | 4: Muscular system |

## 9. 12 條攀岩重點肌肉

全部存在，左右兩側都有，而且都對得到 TA2。三角形數是單側的數字，左右相同（共用網格）。

| 肌肉 | 物件名稱（左右各一，`.l` 與 `.r`） | TA2ID | 單側三角形 | 淺層 |
|---|---|---|---|---|
| 屈指深肌 | `Flexor digitorum profundus.l` / `.r` | 2491 | 7,110 | 否 |
| 屈指淺肌（2 個物件） | `Humero-ulnar head of flexor digitorum superficialis.l` / `.r`；`Radial head of flexor digitorum superficialis.l` / `.r` | 2487、2488（整條肌肉 2486） | 12,798 + 1,276 | 否 |
| 肱肌 | `Brachialis muscle.l` / `.r` | 2469 | 3,478 | 否 |
| 肱橈肌 | `Brachioradialis muscle.l` / `.r` | 2496 | 7,312 | 是 |
| 背闊肌 | `Latissimus dorsi muscle.l` / `.r` | 2231 | 21,580 | 是 |
| 棘上肌 | `Supraspinatus muscle.l` / `.r` | 2457 | 1,430 | 否 |
| 棘下肌 | `Infraspinatus muscle.l` / `.r` | 2458 | 3,166 | 否 |
| 小圓肌 | `Teres minor muscle.l` / `.r` | 2459 | 1,522 | 否 |
| 肩胛下肌 | `Subscapularis muscle.l` / `.r` | 2460 | 2,954 | 否 |
| 前鋸肌 | `Serratus anterior muscle.l` / `.r` | 2307 | 25,240 | 否 |
| 大菱形肌 | `Rhomboid major muscle.l` / `.r` | 2232 | 4,800 | 否 |
| 小菱形肌 | `Rhomboid minor muscle.l` / `.r` | 2233 | 1,494 | 否 |
| 斜方肌（3 個物件） | `Descending part of trapezius muscle.l` / `.r`；`Transverse part of trapezius muscle.l` / `.r`；`Ascending part of trapezius muscle.l` / `.r` | 2227、2228、2229（整條肌肉 2226） | 6,760 + 2,992 + 4,596 | 是 |

- 旋轉肌袖 4 條的父物件都是 `Rotator cuff muscles.g`；背闊肌和兩條菱形肌的父物件是 `Hypaxial muscles of back.g`；斜方肌的父物件是 `Trapezius muscle.g`。
- 屈指深肌、屈指淺肌、肱橈肌等的網格包含肌腱部分，用 `Tendon` 材質槽區分。例如屈指深肌 7,110 個三角形中有 3,729 個是 `Tendon`。

## 10. 停損點（Step 7）判定：通過

- 名稱對應：`Muscles` 集合 509 個物件全部帶有解剖名稱，256 個基底名稱 100% 精確對到 TA2.csv 的 English 欄。左右後綴有問題的只有 1 個物件（`Iliocostalis colli muscle`，約 0.2%），可以從座標判定是左側。無法可靠對應的比例 ≈ 0%，遠低於兩成。
- 12 條重點肌肉：全部存在，左右都有，也都可辨識。

## 11. 給後續任務的建議（未驗證）

- 用 `Bonus collection/Muscular system/Muscles` 選出肌肉，再用名稱關鍵字排除第 4 節列出的 24 個非肌腹結構；骨骼取 `1: Skeletal system` 中面數 > 0、名稱不以 `.g`、`.j`、`.i` 結尾的 MESH。
- 匯出前：清除父子關係並保留變換、套用修改器、忽略 `hide_render`。要不要把左右共用的網格各自實體化，在 Task 2 決定。
- 肌肉三角形總數約 196 萬（不重複約 99 萬），檢視器可能需要減面，Task 2 或 Task 3 要評估。

## 12. Task 2 結果（匯出實測，解決第 7 節的「未驗證」項目）

> 2026-11-28。工具：`tools/export_muscles.py`（Blender 5.3.0 headless）→ `assets-src/raw.glb` → `tools/compress.sh`（gltf-transform 4.5.1：dedup → weld → meshopt）→ `public/models/body.glb`；檢查用 `node tools/check-glb.mjs public/models/body.glb`。

- **FONT `.g` 父物件：已驗證，不影響輸出。** 匯出腳本不交給 glTF 匯出器處理父子關係，而是對每個物件取 depsgraph 評估後的網格（`new_from_object`，修改器已套用），直接乘上 `matrix_world`（已含 `.g` 父物件的 X 軸 90° 旋轉、`matrix_parent_inverse`、`delta_scale`）烘焙進頂點，再建立沒有父物件的新物件匯出。glb 裡沒有任何 FONT、空物件、相機、燈光或動畫，786 個節點全是網格。20 條重點肌肉（10 個名稱 × 左右）的世界邊界框中心和 `inventory.json` 的 `matrix_world` 邊界框比對，誤差最大 0.004 mm。
- **左右鏡像與法線：已驗證。** `.l` 的 `delta_scale x = −1` 被烘焙進頂點，並對行列式為負的物件反轉面的繞向（`Mesh.flip_normals()`）。輸出的節點行列式全部為正（壓縮後節點只剩 meshopt 量化用的正等比縮放與平移）。檢查：20 條重點肌肉的有號體積都 > 0、法線與「頂點−質心」的平均內積都 > 0；所有 `.l`/`.r` 配對的有號體積正負號一致。原始檔裡有 4 個物件兩側都是內外翻轉（`Plantar aponeurosis.l/.r`、`Sinus of frontal bone`、`Sinus of sphenoid bone`），匯出時在有號體積與質心測試都為負時翻正；剩下 `Superficial transverse metatarsal ligament.l/.r` 兩個薄片的兩項測試結果互相矛盾，維持原樣。材質設為單面（`doubleSided: false`），用 Blender Workbench 開背面剔除從前後方向算圖，沒有看到內外翻轉的區塊。
- **姿勢：已用畫面確認。** 前視圖下雙臂下垂略外展，右手拇指朝外側（−X），掌心朝前，符合解剖姿勢。
- **可見性：** 選物件時不看 `hide_render`，509 條肌肉全部輸出。
- **修改器：** SOLIDIFY、SUBSURF（用 viewport 層級）、MIRROR、BOOLEAN 都經由 depsgraph 套用。因此三角形比第 8 節（修改器前）多：肌肉 1,993,184、骨骼 702,015，合計 2,695,199；匯出器與 weld 再去掉 28 個重複或零面積的三角形，最終 **2,695,171**。
- **座標系：** glTF Y 軸朝上、公尺、身體朝 +Z、解剖學左側在 +X。原點在兩腳之間的地面：Blender 座標先平移 `(0, +0.022876, −0.006449)`（腳骨邊界框的 XY 中心、全部幾何的最低點），再轉 Y 軸朝上 `(x, y, z) → (x, z, −y)`。整體邊界框 X −0.3346～0.3346、Y 0～1.7011、Z −0.1530～0.1144。
- **命名：** 節點與網格名稱是 `m:<來源物件名>`／`b:<來源物件名>`，括號、空格、點號都原樣保留；`Iliocostalis colli muscle` 改名為 `m:Iliocostalis colli muscle.l`。每個節點的 `extras` 是 `{"src": "<含前綴的名稱>"}`。**注意：** three.js 的 `GLTFLoader` 會用 `PropertyBinding.sanitizeNodeName` 改寫 `Object3D.name`（空白變底線、去掉 `.`、`:` 等字元），所以 `m:Latissimus dorsi muscle.l` 載入後的 `name` 不會是原字串。後續任務請一律讀 `userData.src`（節點 extras），不要用 `name`。這一點沒有在 three.js 裡實測（目前還沒安裝 three）。
- **材質：** 只有 `muscle`、`tendon`、`bone` 三個，純 PBR 底色，沒有貼圖、沒有 UV。肌腱面（來源 `Tendon` 槽）是獨立的 primitive，共 445,434 個三角形。14 個 `m:` 物件只有 `tendon` primitive：`Calcaneal tendon`、`Common tendinous ring`、`Epicranial aponeurosis`、`Iliotibial tract`、`Tendinous arch of levator ani`、`Tendon of extensor digitorum longus`、`Trochlea of superior oblique muscle`（各左右）。
- **大小與精度：** `body.glb` 14,393,128 bytes（13.7 MiB），沒有減面。meshopt 量化：位置 14 bits（以每個網格的邊界框為範圍）、法線 10 bits。和壓縮前相比，所有節點邊界框的最大誤差 0.0205 mm。
- **記憶體峰值：** Blender 匯出 maximum RSS 2.08–3.95 GB（多次執行），壓縮 0.55 GB，檢查腳本 0.41 GB，都遠低於 8 GB，不需要分區匯出。

## 13. Task 7 結果（場景效能實測）

> 2026-11-28。Apple M4（ANGLE Metal），Chrome 系內建瀏覽器窗格，視窗 1470×920、像素比 2（畫布 2940×1840、MSAA 4×），`npm run dev`。

- **載入：** `body.glb` 完整傳輸 14,056 KB（未快取），下載＋meshopt 解碼＋建場景 304 ms，含著色器預先編譯到可操作 380 ms（本機伺服器）。
- **每幀成本（連續 40 幀旋轉、管線化量測：N 次 render 後一次 readPixels 同步）：** 滑桿 0（全部肌肉）約 5.9–8.8 ms／幀、CPU 送出 1.1–1.4 ms；最外層淡出中（滑桿 0.1，淡出網格多一次深度預繪）約 7.7–8.0 ms；滑桿 0.35／0.6 約 4.5／3.4 ms。都低於 16.7 ms（60 fps）。註：窗格在背景時 requestAnimationFrame 被節流到約 2 Hz，所以沒辦法用 rAF 量真實 fps，以上是渲染吞吐量。
- **`renderer.info`：** 滑桿 0 時 1,015 draw calls、2,695,171 三角形；幾何 1,016、貼圖 2（環境圖）、著色器程式 7–8。
- **記憶體：** JS heap 使用約 69–71 MB（total 約 89 MB）。GPU：頂點＋索引緩衝約 33 MB（量化屬性 Int16 位置、Int8 法線原樣上傳），畫面緩衝（MSAA 色彩＋深度）估計約 165 MB。
- **未降畫質、未減面。**

## 14. 來源標示錯誤與本專案的更正

> 2026-11-28。用 `tools/audit-names.mjs`（`npm run audit:names`）在 `body.glb` 上量測：帶有位置意義的名稱（上／下、前／後、內側／外側、大／小、長／短、淺／深、各部與各頭），用面積加權質心、表面積或邊界框長度排序，一共 85 條預期 × 左右兩側。每條預期都比對兩次：一次用來源物件名稱，一次用目錄（`data/muscles.json`）的名稱。glb 節點名稱只是識別碼，**名稱以目錄為準**，glb 節點不改名。

| 來源物件名稱 | 實際是什麼 | 證據 | 本專案的更正 |
|---|---|---|---|
| `Ascending part of trapezius muscle.l` / `.r` | 斜方肌**降部**（上斜方肌，pars descendens） | 來源 z 1.415–1.575（頸部到肩上方）；glb 質心高度 146.6 cm，是三部分中最高的 | 目錄中斜方肌 parts 的「Descending part of trapezius muscle／斜方肌降部（上斜方肌）」包含這兩個節點 |
| `Descending part of trapezius muscle.l` / `.r` | 斜方肌**升部**（下斜方肌，pars ascendens） | 來源 z 1.120–1.414（肩胛骨內側下方到下胸椎）；glb 質心 130.9 cm，最低 | 目錄中「Ascending part of trapezius muscle／斜方肌升部（下斜方肌）」包含這兩個節點 |

- `Transverse part of trapezius muscle`（質心 140.8 cm，介於兩者之間）標示正確。
- 其他 84 條預期在來源名稱與目錄名稱下都成立，沒有發現**整條肌肉**互換的情形。其中包括第 4 輪補上的位置名稱：橈側／尺側（橈側屈腕肌在尺側屈腕肌外側、橈側伸腕長肌在尺側伸腕肌外側）；拇指／小指（手部的外展、屈、對掌三對，拇指側都在外側）與拇趾／小趾（足部的外展、屈兩對，拇趾側都在內側）；Adductor minimus（目錄沒有中文譯名）在內收大肌上方；第三腓骨肌在腓骨長肌、腓骨短肌前方；腕部屈肌支持帶在伸肌支持帶的掌側。
- 伸趾長肌在目錄裡有一個和整條肌肉同名的「肌腹」部分。名稱稽核現在要求這種名稱寫成 `part:` 或 `whole:`：肌腱在肌腹下方的檢查用肌腹，長度檢查（伸趾長肌比伸趾短肌長）用整條肌肉（肌腹加肌腱，40.6 cm），不再誤用肌腹。
- 兩條預期量測後確認**不是標示錯誤**，改用其他軸：
  - 大圓肌與小圓肌：這個模型裡小圓肌的表面積比較大（93 對 69 cm²），所以不用大小判斷，改用高度。小圓肌在上、大圓肌在下，和來源的功能分色材質一致（小圓肌 `External rotation`、大圓肌 `Internal rotator`）。
  - 環甲肌直部與斜部：兩者前後只差 2 mm，改用內外側判斷。斜部較外側，符合它往後外側附著到下角的走向。
- 屈指淺肌與屈指深肌的質心前後順序受肌腱與前臂角度影響（淺肌質心反而在後 3 mm），所以這一對不放進名稱稽核。改由 `tools/audit-cover.mjs` 從前方量遮蔽：屈指淺肌蓋住屈指深肌 74%。
- **迴旋肌與多裂肌的深淺依網格排，與教科書相反。** 教科書的順序是半棘肌 → 多裂肌 → 迴旋肌（最深）。這個模型的 `Rotatores` 是一整片連續的板狀網格，位在三段多裂肌的後方（淺側）：從後方看，迴旋肌蓋住胸多裂肌 63%、腰多裂肌 51%。照教科書排（多裂肌第 6 層、迴旋肌第 7 層）時，多裂肌在 App 裡任何滑桿位置都只露出 63–167 px、幾乎點不到。所以目錄改成迴旋肌在背部第 6 層、腰／胸／頸多裂肌在第 7 層（背部最深層）：畫面上看得到什麼，就照什麼排。名稱沒有改，兩者仍是各自的肌肉。`npm run audit:cover:self-test` 把教科書順序當成錯誤注入，必須失敗。
- 左右：509 個 `m:` 節點的質心，`.l` 全部在 x > 0、`.r` 全部在 x < 0。
