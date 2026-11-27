# 代號清單

> 由 `npm run docs:ids` 從 `data/muscles.json` 與 `data/groups.json` 產生，請不要手改。
> 亮起檔（見 README 的「亮起檔」）的 `targets` 鍵只能用這裡的代號。

- 肌肉（含肌腱、筋膜、支持帶等結締組織）共 228 個，肌群 38 個。
- 代號由英文學名產生。改英文名會改掉代號，舊的亮起檔就對不上；`tests/logic/ids.test.ts` 會因此失敗。
- 中文名空白的，畫面上只顯示英文名。
- 「左右」的肌肉：`<id>` 是兩側，`<id>:L`／`<id>:R` 是被觀察者自己的左／右側（不是畫面的左右）。

## 肌群（鍵寫成 `group:<肌群代號>`，代表整個肌群的每條肌肉、兩側）

| 肌群代號 | 中文名 | 條數 |
|---|---|---|
| `facial-expression` | 臉部表情肌與頭皮 | 21 |
| `jaw` | 咀嚼肌 | 4 |
| `eye` | 眼外肌與眼瞼 | 11 |
| `sternocleidomastoid` | 胸鎖乳突肌 | 1 |
| `scalenes` | 斜角肌 | 3 |
| `hyoid` | 舌骨上下肌群 | 8 |
| `throat` | 舌、咽、喉肌 | 13 |
| `deep-neck-flexors` | 頸部深層屈肌 | 4 |
| `scapular-stabilisers` | 肩胛穩定肌群 | 5 |
| `lats-teres-major` | 背闊肌與大圓肌 | 2 |
| `chest` | 胸肌 | 3 |
| `abdominals` | 腹肌 | 6 |
| `quadratus-lumborum` | 腰方肌 | 1 |
| `respiratory` | 呼吸肌（橫膈、肋間肌、後鋸肌） | 7 |
| `posterior-neck` | 頸後肌群（夾肌與枕下肌） | 6 |
| `erector-spinae` | 豎脊肌 | 9 |
| `deep-back` | 背部深層肌（橫突棘肌與節段小肌） | 12 |
| `pelvic-floor` | 骨盆底肌 | 6 |
| `retinacula-ligaments` | 支持帶與韌帶 | 12 |
| `deltoid` | 三角肌 | 1 |
| `rotator-cuff` | 旋轉肌袖 | 4 |
| `arm-flexors` | 上臂前側肌群 | 3 |
| `triceps` | 上臂後側肌群（肱三頭肌與肘肌） | 2 |
| `forearm-flexors` | 前臂屈肌群 | 8 |
| `forearm-extensors` | 前臂伸肌群 | 11 |
| `hand-intrinsics` | 手部內在肌 | 10 |
| `glutes` | 臀肌 | 3 |
| `deep-hip-rotators` | 髖部深層外旋肌 | 6 |
| `hip-flexors` | 髖屈肌（髂腰肌） | 2 |
| `tfl-it-band` | 闊筋膜張肌與髂脛束 | 2 |
| `quadriceps-sartorius` | 股四頭肌與縫匠肌 | 5 |
| `adductors` | 內收肌群 | 6 |
| `hamstrings` | 大腿後側肌群（膕旁肌） | 3 |
| `calf` | 小腿後側肌群 | 4 |
| `deep-calf` | 小腿後側深層肌 | 4 |
| `shin` | 小腿前側肌群 | 4 |
| `fibulars` | 腓骨肌群 | 2 |
| `foot-intrinsics` | 足部內在肌與足底腱膜 | 14 |

## 肌肉（依肌群）

### 臉部表情肌與頭皮（`group:facial-expression`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `frontalis` | 額肌 | Frontalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `occipitalis` | 枕肌 | Occipitalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `temporoparietalis` | 顳頂肌 | Temporoparietalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `procerus` |  | Procerus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `nasalis` | 鼻肌 | Nasalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levator-labii-superioris` | 提上唇肌 | Levator labii superioris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levator-nasolabialis` | 提上唇鼻翼肌 | Levator nasolabialis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `zygomaticus-major` | 顴大肌 | Zygomaticus major muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `zygomaticus-minor` | 顴小肌 | Zygomaticus minor muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `risorius` | 笑肌 | Risorius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `orbicularis-oris` | 口輪匝肌 | Orbicularis oris muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `depressor-anguli-oris` | 降口角肌 | Depressor anguli oris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `platysma` | 頸闊肌 | Platysma | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `corrugator-supercilii` | 皺眉肌 | Corrugator supercilii | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `depressor-septi-nasi` | 降鼻中隔肌 | Depressor septi nasi | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levator-anguli-oris` | 提口角肌 | Levator anguli oris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `depressor-labii-inferioris` | 降下唇肌 | Depressor labii inferioris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `mentalis` | 頦肌 | Mentalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `bucinator` | 頰肌 | Bucinator | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `epicranial-aponeurosis` | 帽狀腱膜 | Epicranial aponeurosis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `orbicularis-oculi` | 眼輪匝肌 | Orbicularis oculi muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 咀嚼肌（`group:jaw`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `temporalis` | 顳肌 | Temporalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `masseter` | 咬肌 | Masseter | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `medial-pterygoid` | 翼內肌 | Medial pterygoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lateral-pterygoid` | 翼外肌 | Lateral pterygoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 眼外肌與眼瞼（`group:eye`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `levator-palpebrae-superioris` | 提上瞼肌 | Levator palpebrae superioris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-oblique` | 下斜肌 | Inferior oblique muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-rectus` | 上直肌 | Superior rectus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-rectus` | 下直肌 | Inferior rectus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `medial-rectus` | 內直肌 | Medial rectus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lateral-rectus` | 外直肌 | Lateral rectus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-oblique` | 上斜肌 | Superior oblique muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-tarsus` | 下瞼板 | Inferior tarsus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `trochlea-of-superior-oblique` | 上斜肌滑車 | Trochlea of superior oblique muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-tarsus` | 上瞼板 | Superior tarsus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `common-tendinous-ring` | 總腱環 | Common tendinous ring | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 胸鎖乳突肌（`group:sternocleidomastoid`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `sternocleidomastoid` | 胸鎖乳突肌 | Sternocleidomastoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 斜角肌（`group:scalenes`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `scalenus-anterior` | 前斜角肌 | Scalenus anterior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `scalenus-medius` | 中斜角肌 | Scalenus medius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `scalenus-posterior` | 後斜角肌 | Scalenus posterior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 舌骨上下肌群（`group:hyoid`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `sternohyoid` | 胸骨舌骨肌 | Sternohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `omohyoid` | 肩胛舌骨肌 | Omohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `stylohyoid` | 莖突舌骨肌 | Stylohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `digastric` | 二腹肌 | Digastric muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `sternothyroid` | 胸骨甲狀肌 | Sternothyroid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `thyrohyoid` | 甲狀舌骨肌 | Thyrohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `mylohyoid` | 下頜舌骨肌 | Mylohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `geniohyoid` | 頦舌骨肌 | Geniohyoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 舌、咽、喉肌（`group:throat`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `hyoglossus` | 舌骨舌肌 | Hyoglossus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `genioglossus` | 頦舌肌 | Genioglossus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-pharyngeal-constrictor` | 咽上縮肌 | Superior pharyngeal constrictor | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `middle-pharyngeal-constrictor` | 咽中縮肌 | Middle pharyngeal constrictor | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-pharyngeal-constrictor` | 咽下縮肌 | Inferior pharyngeal constrictor | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `stylopharyngeus` | 莖突咽肌 | Stylopharyngeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `palatopharyngeus` |  | Palatopharyngeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `cricothyroid` | 環甲肌 | Cricothyroid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `posterior-crico-arytenoid` | 環杓後肌 | Posterior crico-arytenoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lateral-crico-arytenoid` | 環杓側肌 | Lateral crico-arytenoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `transverse-arytenoid` | 杓橫肌 | Transverse arytenoid muscle | 正中（`<id>` 或 `<id>:M`） |
| `oblique-arytenoid` | 杓斜肌 | Oblique arytenoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `thyro-arytenoid` | 甲杓肌 | Thyro-arytenoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 頸部深層屈肌（`group:deep-neck-flexors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `longus-colli` | 頸長肌 | Longus colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `longus-capitis` | 頭長肌 | Longus capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rectus-anterior-capitis` | 頭前直肌 | Rectus anterior capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rectus-lateralis-capitis` | 頭外側直肌 | Rectus lateralis capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 肩胛穩定肌群（`group:scapular-stabilisers`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `trapezius` | 斜方肌 | Trapezius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rhomboid-major` | 大菱形肌 | Rhomboid major muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rhomboid-minor` | 小菱形肌 | Rhomboid minor muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levator-scapulae` | 提肩胛肌 | Levator scapulae | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `serratus-anterior` | 前鋸肌 | Serratus anterior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 背闊肌與大圓肌（`group:lats-teres-major`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `latissimus-dorsi` | 背闊肌 | Latissimus dorsi muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `teres-major` | 大圓肌 | Teres major muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 胸肌（`group:chest`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `pectoralis-major` | 胸大肌 | Pectoralis major muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `pectoralis-minor` | 胸小肌 | Pectoralis minor muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `subclavius` | 鎖骨下肌 | Subclavius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 腹肌（`group:abdominals`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `external-abdominal-oblique` | 腹外斜肌 | External abdominal oblique muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rectus-abdominis` | 腹直肌 | Rectus abdominis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `pyramidalis` | 錐狀肌 | Pyramidalis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `internal-abdominal-oblique` | 腹內斜肌 | Internal abdominal oblique muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `transversus-abdominis` | 腹橫肌 | Transversus abdominis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `linea-alba` | 白線 | Linea alba | 正中（`<id>` 或 `<id>:M`） |

### 腰方肌（`group:quadratus-lumborum`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `quadratus-lumborum` | 腰方肌 | Quadratus lumborum muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 呼吸肌（橫膈、肋間肌、後鋸肌）（`group:respiratory`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `serratus-posterior-inferior` | 下後鋸肌 | Serratus posterior inferior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `serratus-posterior-superior` | 上後鋸肌 | Serratus posterior superior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `external-intercostal-muscles` | 肋間外肌 | External intercostal muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `internal-intercostal-muscles` | 肋間內肌 | Internal intercostal muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `innermost-intercostal-muscles` | 肋間最內肌 | Innermost intercostal muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `transversus-thoracis` | 胸橫肌 | Transversus thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `diaphragm` | 橫膈 | Diaphragm | 正中（`<id>` 或 `<id>:M`） |

### 頸後肌群（夾肌與枕下肌）（`group:posterior-neck`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `splenius-capitis` | 頭夾肌 | Splenius capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `splenius-colli` | 頸夾肌 | Splenius colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rectus-posterior-major-capitis` | 頭後大直肌 | Rectus posterior major capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rectus-posterior-minor-capitis` | 頭後小直肌 | Rectus posterior minor capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `obliquus-superior-capitis` | 頭上斜肌 | Obliquus superior capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `obliquus-inferior-capitis` | 頭下斜肌 | Obliquus inferior capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 豎脊肌（`group:erector-spinae`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `iliocostalis-lumborum` | 腰髂肋肌 | Iliocostalis lumborum muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `iliocostalis-thoracis` | 胸髂肋肌 | Iliocostalis thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `iliocostalis-colli` | 頸髂肋肌 | Iliocostalis colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `longissimus-thoracis` | 胸最長肌 | Longissimus thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `longissimus-colli` | 頸最長肌 | Longissimus colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `longissimus-capitis` | 頭最長肌 | Longissimus capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `spinalis-thoracis` | 胸棘肌 | Spinalis thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `spinalis-colli` | 頸棘肌 | Spinalis colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `spinalis-capitis` | 頭棘肌 | Spinalis capitis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 背部深層肌（橫突棘肌與節段小肌）（`group:deep-back`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `semispinalis-thoracis` | 胸半棘肌 | Semispinalis thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `semispinalis-colli` | 頸半棘肌 | Semispinalis colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `multifidus-lumborum` | 腰多裂肌 | Multifidus lumborum muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `multifidus-thoracis` | 胸多裂肌 | Multifidus thoracis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `multifidus-colli` | 頸多裂肌 | Multifidus colli muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `rotatores` | 迴旋肌 | Rotatores | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `interspinales-lumborum-muscles` | 腰棘間肌 | Interspinales lumborum muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `interspinales-thoracis-muscles` | 胸棘間肌 | Interspinales thoracis muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `interspinales-colli-muscles` | 頸棘間肌 | Interspinales colli muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levatores-breves-costarum` |  | Levatores breves costarum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `levatores-longi-costarum` |  | Levatores longi costarum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lateral-intertransversarii-lumborum-muscles` |  | Lateral intertransversarii lumborum muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 骨盆底肌（`group:pelvic-floor`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `external-anal-sphincter` | 肛門外括約肌 | External anal sphincter | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `iliococcygeus` | 髂尾肌 | Iliococcygeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `pubococcygeus` | 恥尾肌 | Pubococcygeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `pubo-analis` |  | Pubo-analis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `coccygeus` | 尾骨肌 | Coccygeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `tendinous-arch-of-levator-ani` | 提肛肌腱弓 | Tendinous arch of levator ani | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 支持帶與韌帶（`group:retinacula-ligaments`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `inguinal-ligament` | 腹股溝韌帶 | Inguinal ligament | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-retinaculum-of-wrist` | 屈肌支持帶（腕） | Flexor retinaculum of wrist | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-retinaculum-of-wrist` | 伸肌支持帶 | Extensor retinaculum of wrist | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superficial-transverse-metacarpal-ligament` |  | Superficial transverse metacarpal ligament | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-retinaculum-of-ankle` | 屈肌支持帶（踝） | Flexor retinaculum of ankle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-extensor-retinaculum-of-ankle` |  | Superior extensor retinaculum of ankle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-extensor-retinaculum-of-ankle` |  | Inferior extensor retinaculum of ankle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-fibular-retinaculum` |  | Superior fibular retinaculum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-fibular-retinaculum` |  | Inferior fibular retinaculum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lateral-patellar-retinaculum` |  | Lateral patellar retinaculum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `medial-patellar-retinaculum` |  | Medial patellar retinaculum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superficial-transverse-metatarsal-ligament` |  | Superficial transverse metatarsal ligament | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 三角肌（`group:deltoid`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `deltoid` | 三角肌 | Deltoid muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 旋轉肌袖（`group:rotator-cuff`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `supraspinatus` | 棘上肌 | Supraspinatus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `infraspinatus` | 棘下肌 | Infraspinatus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `teres-minor` | 小圓肌 | Teres minor muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `subscapularis` | 肩胛下肌 | Subscapularis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 上臂前側肌群（`group:arm-flexors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `biceps-brachii` | 肱二頭肌 | Biceps brachii muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `brachialis` | 肱肌 | Brachialis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `coracobrachialis` | 喙肱肌 | Coracobrachialis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 上臂後側肌群（肱三頭肌與肘肌）（`group:triceps`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `triceps-brachii` | 肱三頭肌 | Triceps brachii muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `anconeus` | 肘肌 | Anconeus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 前臂屈肌群（`group:forearm-flexors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `pronator-teres` | 旋前圓肌 | Pronator teres | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-carpi-radialis` | 橈側屈腕肌 | Flexor carpi radialis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `palmaris-longus` | 掌長肌 | Palmaris longus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-carpi-ulnaris` | 尺側屈腕肌 | Flexor carpi ulnaris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digitorum-superficialis` | 屈指淺肌 | Flexor digitorum superficialis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digitorum-profundus` | 屈指深肌 | Flexor digitorum profundus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-pollicis-longus` | 屈拇長肌 | Flexor pollicis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `pronator-quadratus` | 旋前方肌 | Pronator quadratus | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 前臂伸肌群（`group:forearm-extensors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `brachioradialis` | 肱橈肌 | Brachioradialis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-carpi-radialis-longus` | 橈側伸腕長肌 | Extensor carpi radialis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-carpi-radialis-brevis` | 橈側伸腕短肌 | Extensor carpi radialis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-digitorum` | 伸指肌 | Extensor digitorum | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-digiti-minimi` | 伸小指肌 | Extensor digiti minimi | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-carpi-ulnaris` | 尺側伸腕肌 | Extensor carpi ulnaris | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `supinator` | 旋後肌 | Supinator | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `abductor-pollicis-longus` | 外展拇長肌 | Abductor pollicis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-pollicis-brevis` | 伸拇短肌 | Extensor pollicis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-pollicis-longus` | 伸拇長肌 | Extensor pollicis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-indicis` | 伸食指肌 | Extensor indicis | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 手部內在肌（`group:hand-intrinsics`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `abductor-pollicis-brevis` | 外展拇短肌 | Abductor pollicis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `opponens-pollicis` | 拇指對掌肌 | Opponens pollicis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `abductor-digiti-minimi-of-hand` | 外展小指肌 | Abductor digiti minimi of hand | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digiti-minimi-of-hand` | 屈小指短肌 | Flexor digiti minimi of hand | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `opponens-digiti-minimi-muscle-of-hand` | 小指對掌肌 | Opponens digiti minimi muscle of hand | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `dorsal-interossei-muscles-of-hand` | 背側骨間肌 | Dorsal interossei muscles of hand | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lumbrical-muscles-of-hand` | 蚓狀肌 | Lumbrical muscles of hand | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `palmar-interossei-muscles` | 掌側骨間肌 | Palmar interossei muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-pollicis-brevis` | 屈拇短肌 | Flexor pollicis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-pollicis` | 內收拇肌 | Adductor pollicis | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 臀肌（`group:glutes`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `gluteus-maximus` | 臀大肌 | Gluteus maximus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `gluteus-medius` | 臀中肌 | Gluteus medius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `gluteus-minimus` | 臀小肌 | Gluteus minimus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 髖部深層外旋肌（`group:deep-hip-rotators`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `piriformis` | 梨狀肌 | Piriformis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `superior-gemellus` | 上孖肌 | Superior gemellus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `inferior-gemellus` | 下孖肌 | Inferior gemellus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `obturator-internus` | 閉孔內肌 | Obturator internus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `quadratus-femoris` | 股方肌 | Quadratus femoris muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `obturator-externus` | 閉孔外肌 | Obturator externus | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 髖屈肌（髂腰肌）（`group:hip-flexors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `psoas-major` | 腰大肌 | Psoas major | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `iliacus` | 髂肌 | Iliacus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 闊筋膜張肌與髂脛束（`group:tfl-it-band`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `tensor-fasciae-latae` | 闊筋膜張肌 | Tensor fasciae latae | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `iliotibial-tract` | 髂脛束 | Iliotibial tract | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 股四頭肌與縫匠肌（`group:quadriceps-sartorius`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `rectus-femoris` | 股直肌 | Rectus femoris muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `vastus-lateralis` | 股外側肌 | Vastus lateralis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `vastus-medialis` | 股內側肌 | Vastus medialis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `vastus-intermedius` | 股中間肌 | Vastus intermedius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `sartorius` | 縫匠肌 | Sartorius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 內收肌群（`group:adductors`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `pectineus` | 恥骨肌 | Pectineus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-longus` | 內收長肌 | Adductor longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `gracilis` | 股薄肌 | Gracilis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-brevis` | 內收短肌 | Adductor brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-magnus` | 內收大肌 | Adductor magnus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-minimus` |  | (Adductor minimus) | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 大腿後側肌群（膕旁肌）（`group:hamstrings`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `biceps-femoris` | 股二頭肌 | Biceps femoris muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `semitendinosus` | 半腱肌 | Semitendinosus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `semimembranosus` | 半膜肌 | Semimembranosus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 小腿後側肌群（`group:calf`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `gastrocnemius` | 腓腸肌 | Gastrocnemius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `soleus` | 比目魚肌 | Soleus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `plantaris` | 蹠肌 | Plantaris muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `calcaneal-tendon` | 跟腱 | Calcaneal tendon | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 小腿後側深層肌（`group:deep-calf`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `popliteus` | 膕肌 | Popliteus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digitorum-longus` | 屈趾長肌 | Flexor digitorum longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-hallucis-longus` | 屈拇趾長肌 | Flexor hallucis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `tibialis-posterior` | 脛後肌 | Tibialis posterior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 小腿前側肌群（`group:shin`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `tibialis-anterior` | 脛前肌 | Tibialis anterior muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-digitorum-longus` | 伸趾長肌 | Extensor digitorum longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `fibularis-tertius` | 第三腓骨肌 | Fibularis tertius muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-hallucis-longus` | 伸拇趾長肌 | Extensor hallucis longus | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 腓骨肌群（`group:fibulars`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `fibularis-longus` | 腓骨長肌 | Fibularis longus muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `fibularis-brevis` | 腓骨短肌 | Fibularis brevis muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |

### 足部內在肌與足底腱膜（`group:foot-intrinsics`）

| 代號 | 中文名 | 英文名 | 側別 |
|---|---|---|---|
| `abductor-hallucis` | 外展拇趾肌 | Abductor hallucis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digitorum-brevis` | 屈趾短肌 | Flexor digitorum brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `abductor-digiti-minimi-of-foot` | 外展小趾肌 | Abductor digiti minimi of foot | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `quadratus-plantae` | 蹠方肌 | Quadratus plantae muscle | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `lumbrical-muscles-of-foot` | 蚓狀肌 | Lumbrical muscles of foot | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-digiti-minimi-of-foot` | 屈小趾短肌 | Flexor digiti minimi of foot | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `opponens-digiti-minimi-muscle-of-foot` |  | (Opponens digiti minimi muscle of foot) | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `plantar-interossei-muscles` | 蹠側骨間肌 | Plantar interossei muscles | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-digitorum-brevis` | 伸趾短肌 | Extensor digitorum brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `extensor-hallucis-brevis` | 伸拇趾短肌 | Extensor hallucis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `dorsal-interossei-muscles-of-foot` | 背側骨間肌 | Dorsal interossei muscles of foot | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `flexor-hallucis-brevis` | 屈拇趾短肌 | Flexor hallucis brevis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `adductor-hallucis` | 內收拇趾肌 | Adductor hallucis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
| `plantar-aponeurosis` | 足底腱膜 | Plantar aponeurosis | 左右（`<id>`、`<id>:L`、`<id>:R`） |
