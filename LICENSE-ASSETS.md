# 素材授權與出處

本專案的程式碼之外，`public/models/body.glb` 來自 Z-Anatomy，以下是它的出處與授權。

## 模型 `public/models/body.glb`

- **來源：** Z-Anatomy 的 `Startup.blend`（下載自 https://github.com/Z-Anatomy/Models-of-human-anatomy ，`Z-Anatomy.zip`）。
- **做了哪些改動：** 只匯出肌肉（含肌腱與其他結締組織）和骨骼兩個集合；套用修改器並把姿勢烘焙進頂點；材質合併成肌肉、肌腱、骨骼三種；節點改名為 `m:<原物件名>`／`b:<原物件名>`；以 gltf-transform 做 meshopt 壓縮。形狀沒有修改、沒有減面。
- **授權：** 這個 glb 是衍生作品，依 **創用 CC 姓名標示－相同方式分享 4.0 國際（CC BY-SA 4.0）** 授權：https://creativecommons.org/licenses/by-sa/4.0/ 。再散佈或改作時必須標示出處，並以相同授權釋出。

## 原始授權檔要求的出處標示

以下照錄 Z-Anatomy 授權檔（`License.txt`）中的出處標示。原檔放在不進版控的 `assets-src/download/License.txt`。

模型（MODELS）：

- "BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan"
  （原始模型：https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html ）
- "Z-Anatomy - The libre 3D atlas of anatomy - CC-BY-SA 4.0"

授權檔也列出被參考或改作的其他模型："Brainder" 與 "White matter"（University of Washington）、"Cranial Nerves and Foramina - by University of Dundee, CAHID - CC-BY 4.0"、"Anatomy of the Inner Ear - by University of Dundee School of Medicine - CC-BY-NC-SA 4.0"、"Kidney - by Lissie Cowley - CC-BY-NC 4.0"。這些是腦、神經、內耳與腎臟的模型，不在肌肉或骨骼集合裡，本專案沒有匯出它們（依物件名稱與集合判斷）。

定義文字（DEFINITIONS）："Wikipedia - CC-BY-SA 3.0"。本專案沒有使用 Z-Anatomy 的定義文字。

作者（AUTHORS）：Kousaku OKUBO（原始模型 BodyParts3D）、Gauthier KERVYN（設計、3D、解剖）、Marcin ZIELINSKI（Blender 外掛）、Lluis VINENT（Unity 開發），以及多位解剖名稱譯者。

## 畫面上的出處

畫面右下角有一行：「模型：Z-Anatomy（CC BY-SA 4.0）· BodyParts3D © DBCLS（CC BY-SA 2.1 JP）」。

## 其他內容

- 肌肉的中文名、動作與放鬆方式是本專案撰寫的；放鬆內容是一般保健資訊，不是醫療建議。
- 英文學名與 `standardId` 對應 Terminologia Anatomica 第 2 版（TA2）。
