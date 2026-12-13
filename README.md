# HidaPants 樹皮褲打版工具

把 3D 掃描的 Y 字形樹枝倒過來看成一條褲子（樹幹 → 腰臀、分岔 → 胯下、兩根枝 → 兩條褲管），把樹皮花紋印在褲子上。

**線上版：** https://paulpaulyeh.github.io/HidaPants/

介面有日文、繁體中文、英文三種語言（右上角切換）。

1. **版型**：選尺寸、調整版型，可下載 1:1 SVG 版型。
2. **3D 褲子**：布料模擬預覽。
3. **樹皮貼圖**：每片版片對應到樹的哪個位置。
4. **調整花紋**：左右對調、旋轉、移動、縮放。
5. **輸出印刷檔**：依印刷廠規格（Wonder 昇華轉印：JPG、150 dpi、布寬 152 cm）輸出整張印刷圖，包含褲身、腰頭、側袋布、扣環。

所有運算都在瀏覽器裡進行。自己上傳的樹只存在那個瀏覽器裡（IndexedDB），不會傳到網路上。

## 本機開發

```sh
cd web
npm install
npm run dev      # http://localhost:5173/
npm test
npm run build
```

推到 `main` 之後，GitHub Actions（`.github/workflows/pages.yml`）會自動測試、打包並發布到 GitHub Pages。

整理新的樹（需要 Python）：`web/tools/clean_scan.py`（清除背景與地面）→ `web/tools/build_preset.mjs`（轉成網站用的格式）→ `web/tools/upscale_bark.py`（貼圖 AI 放大，需另外下載 Real-ESRGAN 到 `web/tools/realesrgan/`）。

## 著作權與授權

### 樹的 3D 掃描（`web/public/presets/`）

以下掃描皆由 **曲がり木センター** 發布於 Sketchfab。本站修改：清除背景與地面、裁切；ミズナラ與トチ的貼圖另以 Real-ESRGAN 做 AI 放大。

| 樹 | 原作品 | 授權 |
|---|---|---|
| サクラ（桜）二股 | [【Sold out】二股サクラ](https://sketchfab.com/3d-models/sold-out-c6ff2ff9222847498c4383654fcfc2fa) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| ミズナラ（水楢）二股4 | [【Sold out】ミズナラ 二股4](https://sketchfab.com/3d-models/sold-out-4-01bd5e8b1995464f8658119d6c9b15f0) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |
| トチ（栃）二股 | [【Sold out】トチ 二股](https://sketchfab.com/3d-models/sold-out-cf84c32194e440c7a49382ed84f4df32) | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) |

依 ShareAlike 條款，本站整理後的ミズナラ與トチ模型與貼圖同樣以 CC BY-NC-SA 4.0 提供，**不可商用**。用這兩棵樹的花紋做成商品販售前，請先取得原作者同意。

### 使用的軟體

- [three.js](https://threejs.org/)：MIT License
- [Delaunator](https://github.com/mapbox/delaunator)：ISC License
- [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN)：BSD 3-Clause License（只在製作貼圖時使用，不包含在網站裡）

### 版型

版型結構參考 So Sew Easy 的 Track Pants，只參考結構與比例。公式與尺寸表為自行制定，本 repo 不包含其版型檔。
