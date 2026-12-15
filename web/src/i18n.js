// 多語言：日文（預設）、繁體中文、英文。
// 用法：t('繁體中文原文 {參數}', { 參數: 值 })。索引就是繁體中文原文，日文與英文在下面的表裡。
// 靜態 HTML：applyStatic() 會把頁面上的中文文字換掉（第一次執行時記住原文）。
// 會變動的文字：live(el, () => '...') 綁定後，切換語言時自動重畫。

export const LANGS = [['ja', '日本語'], ['zh', '繁體中文'], ['en', 'English']];
const HTML_LANG = { ja: 'ja', zh: 'zh-Hant-TW', en: 'en' };
const KEY = 'hidapants.lang';
const store = typeof localStorage !== 'undefined' ? localStorage : null;
let lang = store?.getItem(KEY) || 'ja';

// [繁體中文, 日本語, English]
const TABLE = [
  // ---- 標題與步驟 ----
  ['樹皮褲打版工具', '樹皮パンツ型紙ツール', 'Bark Pants Pattern Tool'],
  ['HidaPants 樹皮褲打版工具', 'HidaPants 樹皮パンツ型紙ツール', 'HidaPants Bark Pants Pattern Tool'],
  ['① 版型', '① 型紙', '① Pattern'],
  ['② 3D 褲子', '② 3D パンツ', '② 3D Pants'],
  ['③ 樹皮貼圖', '③ 樹皮マッピング', '③ Bark Mapping'],
  ['④ 調整花紋', '④ 柄の調整', '④ Adjust Bark'],
  ['⑤ 輸出印刷檔', '⑤ 印刷データ出力', '⑤ Print File'],

  // ---- ① 尺寸與版型 ----
  ['尺寸', 'サイズ', 'Size'],
  ['身高', '身長', 'Height'],
  ['腰圍', 'ウエスト', 'Waist'],
  ['臀圍', 'ヒップ', 'Hip'],
  ['人體淨尺寸（公分），男女通用。', 'ヌード寸法（cm）、男女兼用。', 'Body measurements (cm), unisex.'],
  ['版型調整（公分）', '型紙の調整（cm）', 'Pattern adjustment (cm)'],
  ['褲長增減', '丈の増減', 'Length adjustment'],
  ['縫份（公分）', '縫い代（cm）', 'Seam allowance (cm)'],
  ['褲身上緣', 'パンツ上端', 'Top edge of pants'],
  ['外側縫', '脇線', 'Side seam'],
  ['股下', '股下', 'Inseam'],
  ['前後襠', '股ぐり（前後）', 'Crotch seam (front/back)'],
  ['褲口（包鬆緊帶）', '裾（ゴム通し）', 'Hem (elastic casing)'],
  ['腰頭接縫', 'ベルト付け', 'Waistband join seam'],
  ['腰頭另一邊', 'ベルトの反対側', 'Waistband other edge'],
  ['腰頭後中心', 'ベルト後ろ中心', 'Waistband center back'],
  ['檢查', 'チェック', 'Checks'],
  ['成品臀圍', '仕上がりヒップ', 'Finished hip'],
  ['褲長（含腰頭）', 'パンツ丈（ベルト込み）', 'Pants length (incl. waistband)'],
  ['腰頭長（未穿鬆緊帶）', 'ベルト長さ（ゴムなし）', 'Waistband length (before elastic)'],
  ['褲口攤平一圈', '裾回り（平置き）', 'Hem circumference (flat)'],
  ['前股下', '前股下', 'Front inseam'],
  ['後股下', '後ろ股下', 'Back inseam'],
  ['前外側縫', '前脇線', 'Front side seam'],
  ['後外側縫', '後ろ脇線', 'Back side seam'],
  ['整張', '全体表示', 'Fit'],
  ['滾輪縮放・拖曳移動・雙擊回到整張', 'ホイールで拡大縮小・ドラッグで移動・ダブルクリックで全体表示', 'Scroll to zoom · drag to move · double-click to fit'],
  ['下載版型 SVG（1:1）', '型紙 SVG をダウンロード（原寸）', 'Download pattern SVG (1:1)'],

  // ---- 版片名稱（版型圖、印刷檔、3D）----
  ['前片', '前パンツ', 'Front'],
  ['後片', '後ろパンツ', 'Back'],
  ['OBJ（連同 .mtl 與貼圖一起選）、GLB／GLTF，或整包 ZIP（Polycam 等掃描 App 匯出的都可以）',
    'OBJ（.mtl とテクスチャも一緒に選択）、GLB／GLTF、または ZIP 一式（Polycam などのスキャンアプリの書き出しで可）',
    'OBJ (select it together with the .mtl and textures), GLB/GLTF, or a whole ZIP (exports from Polycam and other scan apps work)'],
  ['上傳的樹只存在這個瀏覽器裡，不會傳到網路上；換電腦或清除瀏覽資料就要重新上傳。使用別人的掃描檔請遵守它的授權。',
    'アップロードした木はこのブラウザの中にだけ保存され、インターネットには送信されません。別のパソコンやブラウザのデータ消去後は、もう一度アップロードしてください。他の人のスキャンデータを使うときは、そのライセンスを守ってください。',
    'Uploaded trees are stored only in this browser and are never sent over the internet; on another computer, or after clearing browsing data, upload them again. Respect the licence of anyone else\'s scan you use.'],
  ['刪除「{name}」？（只會刪掉存在這個瀏覽器裡的資料）', '「{name}」を削除しますか？（このブラウザに保存されたデータだけが削除されます）', 'Delete "{name}"? (Only the data stored in this browser is deleted.)'],
  ['著作權・授權', '著作権・ライセンス', 'Credits & licences'],
  ['關閉', '閉じる', 'Close'],
  ['本站修改：{changes}', 'このサイトでの改変：{changes}', 'Changes made here: {changes}'],
  ['清除背景與地面、裁切', '背景と地面の除去、トリミング', 'background and ground removed, trimmed'],
  ['清除背景與地面、裁切、貼圖 AI 放大（Real-ESRGAN）', '背景と地面の除去、トリミング、テクスチャの AI 拡大（Real-ESRGAN）', 'background and ground removed, trimmed, texture AI-upscaled (Real-ESRGAN)'],
  ['樹的 3D 掃描', '木の 3D スキャン', '3D tree scans'],
  ['依「相同方式分享（SA）」條款，本站整理後的這些模型與貼圖，同樣以 CC BY-NC-SA 4.0 提供。',
    '「継承（SA）」条項に従い、このサイトで加工したこれらのモデルとテクスチャも CC BY-NC-SA 4.0 で提供します。',
    'Under the ShareAlike (SA) term, the models and textures as processed on this site are likewise offered under CC BY-NC-SA 4.0.'],
  ['印刷檔的標題列也會印上所用樹的出處與授權。', '印刷データのヘッダーにも、使用した木の出典とライセンスが印刷されます。', 'The print file header also carries the source and licence of the tree used.'],
  ['使用的軟體', '使用ソフトウェア', 'Software used'],
  ['樹皮貼圖 AI 放大，只在製作時使用', '樹皮テクスチャの AI 拡大、制作時のみ使用', 'AI upscaling of the bark textures, used only when preparing them'],
  ['腰頭', 'ウエストベルト', 'Waistband'],
  ['側袋布', '袋布', 'Pocket bag'],
  ['扣環', 'ループ', 'Loop'],
  ['內裡，印刷檔已含樹皮花紋', '裏地、印刷データに樹皮柄あり', 'lining, bark print included in the print file'],
  ['夾在後片側縫袋口中間', '後ろパンツの脇、ポケット口の中央に挟む', 'sandwiched in the back side seam at the middle of the pocket opening'],
  ['左前片', '左前パンツ', 'Left front'],
  ['右前片', '右前パンツ', 'Right front'],
  ['左後片', '左後ろパンツ', 'Left back'],
  ['右後片', '右後ろパンツ', 'Right back'],
  ['臀圍線', 'ヒップライン', 'Hip line'],
  ['股下線', '股下線', 'Crotch line'],
  ['膝線', '膝線', 'Knee line'],
  ['側袋口', 'ポケット口', 'Pocket opening'],
  ['（左右各一）', '（左右各1枚）', ' (one each side)'],
  ['・中間虛線對折・○ 雞眼', '・中央の点線で二つ折り・○ ハトメ', ' · fold on the center dashed line · ○ eyelet'],

  // ---- ① 樹枝掃描 ----
  ['樹枝掃描', '木の3Dスキャン', 'Tree scan'],
  ['刪除這棵樹', 'この木を削除', 'Delete this tree'],
  ['加入新的樹', '新しい木を追加', 'Add a new tree'],
  ['把掃描檔拖到這裡，或點這裡選檔案', 'スキャンファイルをここにドロップ、またはクリックして選択', 'Drop scan files here, or click to choose'],
  ['匯入', '読み込む', 'Import'],
  ['進階：方向與單位', '詳細設定：向きと単位', 'Advanced: orientation and units'],
  ['樹幹 → 枝幹方向', '幹 → 枝の向き', 'Trunk → branch direction'],
  ['自動', '自動', 'Auto'],
  ['單位', '単位', 'Units'],
  ['公尺', 'メートル', 'meters'],
  ['公分', 'センチ', 'centimeters'],
  ['公釐', 'ミリ', 'millimeters'],
  ['自動判斷錯了才需要改，改完再上傳一次。', '自動判定が間違っているときだけ変更し、もう一度アップロードしてください。', 'Change these only if the automatic detection was wrong, then upload again.'],
  ['（還沒有樹，請上傳）', '（木がありません。アップロードしてください）', '(No trees yet, please upload one)'],
  ['樹幹 → 腰臀', '幹 → 腰・ヒップ', 'Trunk → waist/hips'],
  ['粗枝 → 左腳', '太い枝 → 左脚', 'Thick branch → left leg'],
  ['粗枝 → 右腳', '太い枝 → 右脚', 'Thick branch → right leg'],
  ['細枝 → 左腳', '細い枝 → 左脚', 'Thin branch → left leg'],
  ['細枝 → 右腳', '細い枝 → 右脚', 'Thin branch → right leg'],
  ['掃描貼圖解析度', 'スキャンのテクスチャ解像度', 'Scan texture resolution'],
  ['三角形', '三角形', 'Triangles'],
  ['自動判斷', '自動判定', 'Auto-detected'],
  ['方向 {axis}・單位 {unit}', '向き {axis}・単位 {unit}', 'axis {axis}, units {unit}'],
  ['・有地面', '・地面あり', ', ground found'],
  ['主軸', '主軸', 'PCA'],
  ['掃描：', 'スキャン：', 'Scan: '],
  ['授權不可商用：要販售褲子，先取得作者同意。', '非営利ライセンス：パンツを販売する場合は、先に作者の許可を得てください。', 'Non-commercial license: get the author\'s permission before selling the pants.'],
  ['來源檔：{src}', '元ファイル：{src}', 'Source file: {src}'],
  ['腰', 'ウエスト', 'Waist'],
  ['褲口', '裾', 'Hem'],
  ['讀取模型與貼圖…', 'モデルとテクスチャを読み込み中…', 'Reading model and textures…'],
  ['分析樹形（找分岔、轉成褲子方向）…', '木の形を解析中（二股を探してパンツの向きに変換）…', 'Analyzing tree shape (finding the fork, turning it into pants orientation)…'],
  ['分析樹形… {p}%', '木の形を解析中… {p}%', 'Analyzing tree shape… {p}%'],
  ['存檔…', '保存中…', 'Saving…'],
  ['已加入「{name}」：分岔在離樹幹端 {cm} cm 處，保留 {kept} / {total} 個三角形。',
    '「{name}」を追加しました：二股は幹の端から {cm} cm、三角形 {kept} / {total} 個を使用。',
    'Added "{name}": fork {cm} cm from the trunk end, kept {kept} / {total} triangles.'],
  ['到 ③ 看樹皮貼在褲子上的樣子；如果左右或正面不對，在 ④ 調整。', '③ でパンツに貼った樹皮を確認し、左右や前側が違う場合は ④ で調整してください。', 'See the bark on the pants in ③; if left/right or the front is wrong, adjust it in ④.'],
  ['網址裡找不到模型編號（應該像 https://sketchfab.com/3d-models/名稱-32碼編號）', 'URL にモデル ID が見つかりません（https://sketchfab.com/3d-models/名前-32桁のID の形式です）', 'No model ID in the URL (it should look like https://sketchfab.com/3d-models/name-32-character-id)'],
  ['「{name}」沒有開放下載', '「{name}」はダウンロードできません', '"{name}" is not downloadable'],
  ['這個模型沒有可以用的下載格式', 'このモデルには使えるダウンロード形式がありません', 'This model has no usable download format'],
  ['下載「{name}」（{kind}）… {mb} MB', '「{name}」をダウンロード中（{kind}）… {mb} MB', 'Downloading "{name}" ({kind})… {mb} MB'],
  ['已刪除「{name}」', '「{name}」を削除しました', 'Deleted "{name}"'],
  ['樹：{name}', '木：{name}', 'Tree: {name}'],
  ['樹：{name}（{credit}）', '木：{name}（{credit}）', 'Tree: {name} ({credit})'],
  // 讀檔錯誤
  ['這個 glTF 用了 Draco／Meshopt 壓縮，目前不支援；請改用 OBJ 或原始檔下載', 'この glTF は Draco／Meshopt 圧縮のため未対応です。OBJ か元ファイルをダウンロードしてください', 'This glTF uses Draco/Meshopt compression, which is not supported; use OBJ or the original file instead'],
  ['讀不了 glTF：{msg}', 'glTF を読み込めません：{msg}', 'Could not read glTF: {msg}'],
  ['這個模型沒有貼圖（或沒有貼圖座標），沒辦法取樹皮花紋', 'このモデルにはテクスチャ（または UV）がないため、樹皮柄を取得できません', 'This model has no texture (or no UVs), so there is no bark pattern to use'],
  ['{n} 個沒有貼圖的部分已略過', 'テクスチャのない部分 {n} 個を除外しました', 'Skipped {n} untextured parts'],
  ['{n} 張貼圖已拼成一張（{w} × {h} px）', 'テクスチャ {n} 枚を1枚にまとめました（{w} × {h} px）', 'Combined {n} textures into one ({w} × {h} px)'],
  ['找不到 3D 模型（.obj、.glb 或 .gltf）', '3D モデル（.obj・.glb・.gltf）が見つかりません', 'No 3D model found (.obj, .glb or .gltf)'],
  ['存檔失敗（{file}）', '保存に失敗しました（{file}）', 'Saving failed ({file})'],
  ['刪除失敗', '削除に失敗しました', 'Delete failed'],
  ['下載失敗（{status}）', 'ダウンロードに失敗しました（{status}）', 'Download failed ({status})'],
  ['不是 ZIP 檔', 'ZIP ファイルではありません', 'Not a ZIP file'],
  ['ZIP 目錄損壞', 'ZIP の目次が壊れています', 'The ZIP directory is damaged'],
  ['ZIP 裡的 {name} 用了不支援的壓縮方式', 'ZIP 内の {name} は未対応の圧縮方式です', '{name} in the ZIP uses an unsupported compression method'],
  ['這個模型沒有開放下載', 'このモデルはダウンロードできません', 'This model is not downloadable'],
  ['找不到這個模型', 'モデルが見つかりません', 'Model not found'],
  ['網址裡找不到模型編號', 'URL にモデル ID が見つかりません', 'No model ID in the URL'],
  // 樹形分析（treePrep.js）
  ['三角形太少（{n} 個），不像是樹的掃描', '三角形が少なすぎます（{n} 個）。木のスキャンではないようです', 'Too few triangles ({n}); this does not look like a tree scan'],
  ['整體大小 {cm} cm，看起來不太對，單位可能要手動指定', '全体の大きさが {cm} cm で不自然です。単位を手動で指定してください', 'Overall size {cm} cm looks wrong; you may need to set the units manually'],
  ['找不到分岔：要是一根樹幹分成兩根枝幹的 Y 字形。可以試著在「進階」手動指定方向或單位。', '二股が見つかりません：1本の幹が2本の枝に分かれた Y 字形である必要があります。「詳細設定」で向きや単位を手動で指定してみてください。', 'No fork found: the scan must be a Y shape, one trunk splitting into two branches. Try setting the orientation or units under "Advanced".'],
  ['分岔附近的切片是空的，掃描可能有破洞', '二股付近の断面が空です。スキャンに穴があるかもしれません', 'The cross-section near the fork is empty; the scan may have holes'],
  ['分岔上方分不出兩根枝幹', '二股の上で2本の枝に分けられません', 'Could not separate two branches above the fork'],
  ['有一根枝幹太短（不到 5 cm）', '枝の1本が短すぎます（5 cm 未満）', 'One branch is too short (under 5 cm)'],
  ['樹幹只有 {cm} cm，腰臀部分的花紋會被拉長很多', '幹が {cm} cm しかないため、腰・ヒップの柄が大きく引き伸ばされます', 'The trunk is only {cm} cm, so the pattern on the waist and hips will be stretched a lot'],
  ['枝幹偏短（{l}／{r} cm），褲管的花紋會被拉長很多', '枝が短め（{l}／{r} cm）のため、脚の柄が大きく引き伸ばされます', 'The branches are short ({l}/{r} cm), so the pattern on the legs will be stretched a lot'],

  // ---- ②③④ 3D ----
  ['視角', '視点', 'View'],
  ['正面', '正面', 'Front'],
  ['背面', '背面', 'Back'],
  ['側面', '側面', 'Side'],
  ['斜角', '斜め', 'Angle'],
  ['布料模擬（重力）', '布シミュレーション（重力）', 'Cloth simulation (gravity)'],
  ['顯示人台', 'ボディを表示', 'Show mannequin'],
  ['布面', '生地', 'Surface'],
  ['10 cm 方格', '10 cm 方眼', '10 cm grid'],
  ['樹皮', '樹皮', 'Bark'],
  ['素色', '無地', 'Plain'],
  ['旁邊顯示原本的樹', '元の木を横に表示', 'Show the original tree beside'],
  ['重新模擬', '再シミュレーション', 'Re-simulate'],
  ['拖曳旋轉・滾輪縮放・右鍵平移。布料模擬：褲子穿在人台上受重力垂墜，腰頭鬆緊帶箍在腰上、褲口鬆緊帶收在腳踝。方格是貼在版片上的 10 cm 格子；樹皮是從掃描的樹立體投影到每一片版片上的花紋。',
    'ドラッグで回転・ホイールで拡大縮小・右ドラッグで移動。布シミュレーション：パンツをボディに着せて重力で垂らし、ウエストのゴムは腰に、裾のゴムは足首に留まります。方眼は各パーツに貼った 10 cm のマス目、樹皮はスキャンした木を各パーツに立体投影した柄です。',
    'Drag to rotate, scroll to zoom, right-drag to pan. Cloth simulation: the pants hang on the mannequin under gravity, with the waist elastic around the waist and the hem elastic at the ankles. The grid is a 10 cm grid on each piece; the bark is the pattern projected in 3D from the scanned tree onto each piece.'],
  ['幾何包覆預覽（沒有重力）', '形状プレビュー（重力なし）', 'Geometric preview (no gravity)'],
  ['模擬中… {p}%', 'シミュレーション中… {p}%', 'Simulating… {p}%'],
  ['模擬完成', 'シミュレーション完了', 'Simulation done'],
  ['建立布料模型…', '布モデルを作成中…', 'Building cloth model…'],
  ['樹皮對應', '樹皮の対応', 'Bark mapping'],
  ['把掃描的 Y 字樹幹倒過來穿上：樹幹 → 腰臀，分岔 → 胯下，兩根枝幹 → 兩條褲管。左右腳各自縮放，剛好貼滿。',
    'スキャンした Y 字の木を逆さにして穿く形に：幹 → 腰・ヒップ、二股 → 股、2本の枝 → 2本の脚。左右の脚はそれぞれ拡大縮小してぴったり覆います。',
    'The scanned Y-shaped tree is worn upside down: trunk → waist and hips, fork → crotch, two branches → two legs. Each leg is scaled separately to fit exactly.'],
  ['粗的枝幹改到右腳', '太い枝を右脚にする', 'Put the thicker branch on the right leg'],
  ['調整花紋', '柄の調整', 'Adjust bark'],
  ['旋轉（哪一面朝正面）', '回転（どの面を前にするか）', 'Rotate (which side faces front)'],
  ['上下移動', '上下に移動', 'Move up/down'],
  ['放大（只取樹的一段）', '拡大（木の一部分だけ使う）', 'Zoom (use only part of the tree)'],
  ['胯下過渡範圍', '股のぼかし幅', 'Crotch blend width'],
  ['恢復預設', '初期値に戻す', 'Reset'],
  ['旁邊的樹上會標出腰頭、胯下、褲口對到樹的哪裡，紅色箭頭是褲子正面的方向。上下移動或放大後，分岔就不再剛好在胯下。',
    '隣の木に、ウエスト・股・裾が木のどこに当たるかを表示します。赤い矢印はパンツの前側の向きです。上下移動や拡大をすると、二股はちょうど股の位置ではなくなります。',
    'The tree beside the pants shows where the waistband, crotch and hems fall on it; the red arrow is the front of the pants. After moving or zooming, the fork no longer sits exactly at the crotch.'],
  ['樹皮投影中… {p}%', '樹皮を投影中… {p}%', 'Projecting bark… {p}%'],
  ['細緻化中… {p}%', '高精細化中… {p}%', 'Refining… {p}%'],
  ['無法載入樹：{msg}', '木を読み込めません：{msg}', 'Could not load the tree: {msg}'],
  ['完成（細緻化 {s} 秒）', '完了（高精細化 {s} 秒）', 'Done (refined in {s} s)'],
  ['預覽完成，細緻化中…', 'プレビュー完了、高精細化中…', 'Preview ready, refining…'],
  ['載入樹的掃描資料…', '木のスキャンデータを読み込み中…', 'Loading tree scan…'],
  ['找不到 {dir}tree.json', '{dir}tree.json が見つかりません', '{dir}tree.json not found'],
  ['樹幹（長 × 周長）', '幹（長さ × 周囲）', 'Trunk (length × circumference)'],
  ['放大倍率 腰臀（高／寬）', '拡大率 腰・ヒップ（縦／横）', 'Scale, waist/hips (height/width)'],
  ['放大倍率 左腳', '拡大率 左脚', 'Scale, left leg'],
  ['放大倍率 右腳', '拡大率 右脚', 'Scale, right leg'],
  ['印出解析度（dpi）', '印刷解像度（dpi）', 'Print resolution (dpi)'],
  ['腰頭上緣', 'ベルト上端', 'Waistband top'],
  ['胯下', '股', 'Crotch'],
  ['左褲口', '左裾', 'Left hem'],
  ['右褲口', '右裾', 'Right hem'],
  ['縮小顯示 {p}%', '{p}% に縮小表示', 'Shown at {p}%'],

  // ---- ⑤ 印刷 ----
  ['印刷廠：Wonder 昇華轉印', '印刷会社：Wonder 昇華転写', 'Printer: Wonder sublimation printing'],
  ['Wonder 昇華轉印', 'Wonder 昇華転写', 'Wonder sublimation printing'],
  ['88% 聚酯纖維 / 12% LYCRA 針織', 'ポリエステル 88% / LYCRA 12% ニット', '88% polyester / 12% LYCRA knit'],
  ['約 8 個工作天', '約 8 営業日', 'about 8 working days'],
  ['腰頭可以直放（四面彈布料可用，會自動挑比較省的排法）', 'ウエストベルトの縦向き配置を許可（4方向ストレッチ生地なら可・節約できる配置を自動で選択）', 'Allow the waistband lengthwise (fine for 4-way stretch fabric; the more economical layout is chosen automatically)'],
  ['輸出印刷檔 JPG（150 dpi）', '印刷データを出力 JPG（150 dpi）', 'Export print file JPG (150 dpi)'],
  ['印刷檔包含全部 11 片：褲身 4 片、腰頭、側袋布 4 片（印各自藏在後面那塊褲身的花紋）、扣環 2 條（印後片袋口旁的花紋）。',
    '印刷データには全 11 パーツが入ります：パンツ本体 4 枚、ウエストベルト、袋布 4 枚（それぞれ裏側に重なる本体部分の柄）、ループ 2 本（後ろパンツのポケット口付近の柄）。',
    'The print file contains all 11 pieces: 4 leg panels, the waistband, 4 pocket bags (each printed with the bark of the panel it sits behind) and 2 loops (bark from beside the back pocket opening).'],
  ['左側袋布（前）', '左袋布（前）', 'Left pocket bag (front)'],
  ['左側袋布（後）', '左袋布（後ろ）', 'Left pocket bag (back)'],
  ['右側袋布（前）', '右袋布（前）', 'Right pocket bag (front)'],
  ['右側袋布（後）', '右袋布（後ろ）', 'Right pocket bag (back)'],
  ['左扣環', '左ループ', 'Left loop'],
  ['右扣環', '右ループ', 'Right loop'],
  ['印刷排版預覽（布的正面朝上，布紋方向 = 布的長度方向）。灰線是裁切線（含縫份），右上角黑線是 10 cm 比例尺，印好可以量來確認比例。',
    '印刷レイアウトのプレビュー（生地の表が上、地の目 = 生地の長さ方向）。灰色の線は裁断線（縫い代込み）、右上の黒線は 10 cm のスケールで、印刷後に測って縮尺を確認できます。',
    'Print layout preview (fabric face up, grain = length of the fabric). Gray lines are cutting lines (including seam allowance); the black line at top right is a 10 cm scale you can measure after printing.'],
  ['布料', '生地', 'Fabric'],
  ['布寬', '生地幅', 'Fabric width'],
  ['檔案', 'ファイル', 'File'],
  ['印刷長度', '印刷の長さ', 'Print length'],
  ['{len} cm（{yd} 碼）', '{len} cm（{yd} ヤード）', '{len} cm ({yd} yd)'],
  ['估價', '見積もり', 'Estimate'],
  ['約 NT${price}（{yd} 碼 × {ppy}）', '約 NT${price}（{yd} ヤード × {ppy}）', 'about NT${price} ({yd} yd × {ppy})'],
  ['圖檔大小', '画像サイズ', 'Image size'],
  ['交期', '納期', 'Lead time'],
  ['印刷圖案實際範圍 {w} × {h} cm（{pw} × {ph} px・{dpi} dpi）', '柄の実寸 {w} × {h} cm（{pw} × {ph} px・{dpi} dpi）', 'Printed artwork {w} × {h} cm ({pw} × {ph} px, {dpi} dpi)'],
  ['排料計算中…', '配置を計算中…', 'Working out the layout…'],
  ['用布約 {yd} 碼（以 {order} 碼訂購）', '生地 約 {yd} ヤード（{order} ヤードで注文）', 'Fabric ≈ {yd} yd (order {order} yd)'],
  ['{size}　布寬 {w} cm × 長 {l} cm', '{size}　生地幅 {w} cm × 長さ {l} cm', '{size}   fabric width {w} cm × length {l} cm'],
  ['載入高解析樹皮貼圖…', '高解像度の樹皮テクスチャを読み込み中…', 'Loading high-res bark texture…'],
  ['計算樹皮對應… {p}%', '樹皮の対応を計算中… {p}%', 'Mapping bark… {p}%'],
  ['產生印刷檔… {p}%', '印刷データを作成中… {p}%', 'Writing print file… {p}%'],
  ['輸出失敗：{msg}', '出力に失敗しました：{msg}', 'Export failed: {msg}'],
  ['完成（{s} 秒）：{w} × {h} px、{mb} MB。', '完了（{s} 秒）：{w} × {h} px、{mb} MB。', 'Done ({s} s): {w} × {h} px, {mb} MB. '],
  ['樹皮貼圖：AI 放大版（{px} px）。', '樹皮テクスチャ：AI 拡大版（{px} px）。', 'Bark texture: AI-upscaled ({px} px).'],
  ['樹皮貼圖：原圖（{px} px），還沒做 AI 放大。', '樹皮テクスチャ：元画像（{px} px）、AI 拡大はまだです。', 'Bark texture: original ({px} px), not AI-upscaled yet.'],
  ['再下載一次', 'もう一度ダウンロード', 'Download again'],
  ['準備中…', '準備中…', 'Preparing…'],
  ['HidaPants 樹皮褲 {size}　{vendor}　{dpi} dpi　布寬 {w} cm × 長 {l} cm　右上黑線 = 10 cm',
    'HidaPants 樹皮パンツ {size}　{vendor}　{dpi} dpi　生地幅 {w} cm × 長さ {l} cm　右上の黒線 = 10 cm',
    'HidaPants bark pants {size}   {vendor}   {dpi} dpi   fabric width {w} cm × length {l} cm   black line at top right = 10 cm'],
  ['{size} {name}　正面朝上・布紋 ↕', '{size} {name}　表が上・地の目 ↕', '{size} {name}   face up · grain ↕'],
];

const DICT = { ja: new Map(), en: new Map() };
for (const [zh, ja, en] of TABLE) { DICT.ja.set(zh, ja); DICT.en.set(zh, en); }

export const getLang = () => lang;
export function t(zh, params) {
  let s = lang === 'zh' ? zh : (DICT[lang]?.get(zh) ?? zh);
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return s;
}
// 名稱可以是字串，或 { ja, zh, en }
export const pick = v => (v && typeof v === 'object' ? v[lang] ?? v.zh ?? v.ja ?? v.en ?? '' : v ?? '');

// ---- 頁面 ----
const listeners = new Set();
export const onLangChange = fn => listeners.add(fn);
const lives = new Map();      // el → { fn, html }
export function live(el, fn, html = false) {
  if (!el) return;
  lives.set(el, { fn, html });
  html ? (el.innerHTML = fn()) : (el.textContent = fn());
}

const original = new Map();   // 文字節點 → 原本的中文；元素 → { placeholder }
const CJK = /[㐀-鿿]/;
let scanned = false;
export function applyStatic(root = document.body) {
  // 只在第一次記住靜態 HTML 的原文；之後程式產生的文字由 live() 與各自的重畫負責
  if (!scanned) { scanned = true; scan(root); }
  for (const [n, v] of original) {
    if (typeof v === 'string') {
      const lead = v.match(/^\s*/)[0], tail = v.match(/\s*$/)[0];
      n.nodeValue = lead + t(v.trim()) + tail;
    } else n.placeholder = t(v.placeholder);
  }
  document.documentElement.lang = HTML_LANG[lang];
  document.title = t('HidaPants 樹皮褲打版工具');
}
function scan(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!original.has(n) && CJK.test(n.nodeValue) && !n.parentElement?.closest('[data-i18n-skip], svg, script, style')) original.set(n, n.nodeValue);
  }
  for (const el of root.querySelectorAll('[placeholder]')) if (!original.has(el) && CJK.test(el.placeholder)) original.set(el, { placeholder: el.placeholder });
}

export function setLang(l) {
  if (!LANGS.some(([k]) => k === l)) return;
  lang = l;
  store?.setItem(KEY, l);
  if (typeof document === 'undefined') return;
  applyStatic();
  for (const [el, { fn, html }] of lives) {
    if (!el.isConnected) { lives.delete(el); continue; }
    html ? (el.innerHTML = fn()) : (el.textContent = fn());
  }
  listeners.forEach(fn => fn(l));
}
// Web Worker 裡：只換語言，不碰頁面
export const useLang = l => { if (l) lang = l; };
