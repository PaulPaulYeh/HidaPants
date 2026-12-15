import { draftTrousers, DEFAULT_OPTIONS, SIZE_CHART, SIZES } from './pattern.js';
import { patternSvg } from './patternSvg.js';
import { buildPants3D } from './pants3d.js';
import { printLayout, VENDORS } from './printLayout.js';
import { initTreePanel } from './treePanel.js';
import { attachPanZoom } from './panZoom.js';
import { t, live, applyStatic, setLang, getLang, onLangChange, LANGS } from './i18n.js';

let viewer = null;          // 3D 檢視器第一次切到 ② 才建立
let currentStep = 'pattern';

const ALLOWANCE_FIELDS = [
  ['waist', '褲身上緣', 1], ['side', '外側縫', 1], ['inseam', '股下', 1], ['crotch', '前後襠', 1],
  ['hem', '褲口（包鬆緊帶）', 3.5], ['wbSeam', '腰頭接縫', 1], ['wbTop', '腰頭另一邊', 1],
  ['wbEndL', '腰頭後中心', 1], ['wbEndR', '腰頭後中心', 1],
];

const state = {
  options: { ...DEFAULT_OPTIONS },
  allowance: Object.fromEntries(ALLOWANCE_FIELDS.map(([k, , v]) => [k, v])),
};

function buildSizePicker() {
  const el = document.getElementById('size-picker');
  el.innerHTML = SIZES.map(s => `<button type="button" data-size="${s}" class="${s === state.options.size ? 'active' : ''}">${s}</button>`).join('');
  el.addEventListener('click', e => {
    const s = e.target.dataset.size;
    if (!s) return;
    state.options.size = s;
    el.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.size === s));
    render();
  });
  const range = r => `${r[0]}–${r[1]}`;
  live(document.getElementById('size-chart'), () =>
    `<tr><th>${t('尺寸')}</th><th>${t('身高')}</th><th>${t('腰圍')}</th><th>${t('臀圍')}</th></tr>` +
    SIZES.map(s => { const c = SIZE_CHART[s]; return `<tr data-size="${s}" class="${s === state.options.size ? 'active' : ''}"><td>${s}</td><td>${range(c.height)}</td><td>${range(c.waist)}</td><td>${range(c.hip)}</td></tr>`; }).join(''), true);
}

function buildNumberForm(el, fields, target) {
  const seen = new Set();
  for (const [key, label] of fields) {
    if (seen.has(label)) continue;          // 腰頭兩端共用一個欄位
    seen.add(label);
    const l = document.createElement('label');
    l.innerHTML = `<span></span><input type="number" step="0.5" name="${key}" value="${target[key]}">`;
    live(l.firstChild, () => t(label));
    el.append(l);
  }
  el.addEventListener('input', e => {
    const v = parseFloat(e.target.value);
    if (!Number.isFinite(v)) return;
    target[e.target.name] = v;
    if (e.target.name === 'wbEndL') target.wbEndR = v;
    render();
  });
}

let currentSvg = '';
const patternView = attachPanZoom(document.getElementById('pattern-svg'));
document.getElementById('pz-in').addEventListener('click', () => patternView.zoomIn());
document.getElementById('pz-out').addEventListener('click', () => patternView.zoomOut());
document.getElementById('pz-fit').addEventListener('click', () => patternView.reset());
function render() {
  const draft = draftTrousers(state.options);
  currentSvg = patternSvg(draft, state.allowance, { tr: t });
  const svg = document.getElementById('pattern-svg');
  const doc = new DOMParser().parseFromString(currentSvg, 'image/svg+xml').documentElement;
  svg.innerHTML = doc.innerHTML;
  patternView.setBase(doc.getAttribute('viewBox'));
  document.querySelectorAll('#size-chart tr[data-size]').forEach(tr => tr.classList.toggle('active', tr.dataset.size === state.options.size));

  if (viewer) update3d(draft);
  if (currentStep === 'bark' || barkImages) updateBark();
  if (currentStep === 'print') drawPrintPreview();

  const c = draft.checks, d = draft.dims;
  const rows = [
    ['成品臀圍', d.garmentHip],
    ['褲長（含腰頭）', c.outseamTotal],
    ['腰頭長（未穿鬆緊帶）', c.waistTotal],
    ['褲口攤平一圈', d.hemCirc],
    ['前股下', c.inseamFront], ['後股下', c.inseamBack],
    ['前外側縫', c.sideFront], ['後外側縫', c.sideBack, Math.abs(c.sideFront - c.sideBack) > 1],
  ];
  document.getElementById('checks').innerHTML = rows
    .map(([k, v, warn]) => `<dt>${t(k)}</dt><dd class="${warn ? 'warn' : ''}">${v.toFixed(1)}</dd>`).join('');
}

document.getElementById('download-svg').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([currentSvg], { type: 'image/svg+xml' }));
  a.download = `hidapants-${state.options.size}.svg`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// ===== 3D：布料模擬（背景執行）或幾何包覆預覽 =====
let worker = null, simKey = '';
function update3d(draft, force = false) {
  const useSim = document.getElementById('opt-sim').checked;
  const status = document.getElementById('sim-status');
  if (!useSim) {
    worker?.postMessage({ size: state.options.size, options: state.options, frames: 0 });   // 停止
    simKey = '';
    viewer.setPants(buildPants3D(draft, { gather: true }));
    live(status, () => t('幾何包覆預覽（沒有重力）'));
    return;
  }
  const key = JSON.stringify(state.options);
  if (key === simKey && !force) return;
  simKey = key;
  if (!worker) {
    worker = new Worker(new URL('./clothWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'model') viewer.setClothModel(m);
      else if (m.type === 'frame') { viewer.updateCloth(m.positions, m.ropes); const p = Math.round(m.frame / m.frames * 100); live(status, () => t('模擬中… {p}%', { p })); }
      else if (m.type === 'done') live(status, () => t('模擬完成'));
    };
  }
  live(status, () => t('建立布料模型…'));
  worker.postMessage({ size: state.options.size, options: state.options, frames: 150 });
}

// ===== 樹皮貼圖（背景計算，每片版片一張圖）=====
// ① 選的樹：換樹時重算樹皮、換掉旁邊那棵樹
const BASE = import.meta.env.BASE_URL;
const trees = initTreePanel({ base: BASE, onChange: () => {
  barkStats = null;
  live(document.getElementById('bark-tree'), () => t('樹：{name}', { name: trees.name() }));
  if (viewer) viewer.setTreeVisible(document.getElementById('opt-tree').checked, BASE, trees.dir());
  if (barkImages || currentStep === 'bark' || currentStep === 'adjust' || currentStep === 'print') updateBark();
} });
// 著作權・授權視窗
const creditsDlg = document.getElementById('credits');
document.getElementById('credits-open').addEventListener('click', async () => {
  await trees.ready;
  live(document.getElementById('credits-body'), () => trees.creditsHtml(), true);
  creditsDlg.showModal();
});
trees.ready.then(() => {
  live(document.getElementById('bark-tree'), () => t('樹：{name}', { name: trees.name() }));
  if (barkKey && !barkKey.startsWith(JSON.stringify(trees.dir()))) updateBark();     // 清單載入前就開始算了：用對的樹重算
});

const PLACEMENT_DEFAULT = { swapLegs: false, rotate: 0, shift: 0, zoom: 1, blend: 6 };
const placement = { ...PLACEMENT_DEFAULT };
let barkWorker = null, barkKey = '', barkImages = null, barkStats = null, barkScales = null;
function updateBark() {
  const key = JSON.stringify(trees.dir()) + JSON.stringify([state.options, placement]);
  if (key === barkKey) return;
  barkKey = key;
  const status = document.getElementById('bark-status');
  if (!barkWorker) {
    barkWorker = new Worker(new URL('./barkWorker.js', import.meta.url), { type: 'module' });
    barkWorker.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') { const p = Math.round(m.f * 100); live(status, () => t(m.pass ? '細緻化中… {p}%' : '樹皮投影中… {p}%', { p })); }
      else if (m.type === 'error') live(status, () => t('無法載入樹：{msg}', { msg: m.message }));
      else if (m.type === 'done') {
        barkImages = m.images;
        viewer?.setBarkImages(m.images);
        barkBitmaps = null;
        if (currentStep === 'print') drawPrintPreview();
        live(status, () => (m.final ? t('完成（細緻化 {s} 秒）', { s: (m.ms / 1000).toFixed(1) }) : t('預覽完成，細緻化中…')));
        barkStats = m.stats; barkScales = m.scales;
        showBarkStats(m.stats, m.scales);
        updateTreeMarkers();
      }
    };
  }
  live(status, () => t('載入樹的掃描資料…'));
  barkWorker.postMessage({ size: state.options.size, options: state.options, placement, ppc: [2, 5], base: BASE, dir: trees.dir(), lang: getLang() });
}

// 旁邊那棵樹上的標記：褲子的腰頭、胯下、褲口各對到樹的哪個高度，以及正面方向
function updateTreeMarkers() {
  if (!viewer || !barkStats) return;
  const st = barkStats, z = placement.zoom, sh = placement.shift;
  const lo = Math.min(st.legEnd.L, st.legEnd.R);
  const clamp = (v, a = lo) => Math.min(st.trunkTop, Math.max(a, v));
  const r = placement.rotate * Math.PI / 180, sr = Math.sin(r), cr = Math.cos(r);
  const legOf = { '左褲口': placement.swapLegs ? 'R' : 'L', '右褲口': placement.swapLegs ? 'L' : 'R' };
  viewer.setTreeMarkers({
    top: clamp(st.trunkTop / z - sh), crotch: clamp(-sh),
    hems: Object.entries(legOf).map(([n, k]) => ({ name: t(n), y: clamp(st.legEnd[k] / z - sh, st.legEnd[k]), ring: st.rings[k] })),
    rings: st.rings,
    front: placement.swapLegs ? [sr, -cr] : [-sr, cr],
  });
}

function showBarkStats(st, sc) {
  const thick = placement.swapLegs ? '右' : '左', thin = placement.swapLegs ? '左' : '右';
  const f = v => v.toFixed(1);
  const row = (k, v, warn) => `<dt>${t(k)}</dt><dd class="${warn ? 'warn' : ''}">${v}</dd>`;
  const lowRes = r => r.dpi < 150;
  document.getElementById('bark-stats').innerHTML = [
    row('樹幹（長 × 周長）', `${f(st.trunkLength)} × ${f(st.trunkCirc)}`),
    row(`粗枝 → ${thick}腳`, `${f(st.legLength.L)} × ${f(st.legCirc.L)}`),
    row(`細枝 → ${thin}腳`, `${f(st.legLength.R)} × ${f(st.legCirc.R)}`),
    row('放大倍率 腰臀（高／寬）', `${f(sc.trunk.v)}／${f(sc.trunk.h)}`),
    row(`放大倍率 ${thick}腳`, `${f(sc.L.v)}／${f(sc.L.h)}`),
    row(`放大倍率 ${thin}腳`, `${f(sc.R.v)}／${f(sc.R.h)}`),
    row('印出解析度（dpi）', `${Math.round(Math.min(sc.trunk.dpi, sc.L.dpi, sc.R.dpi))}～${Math.round(Math.max(sc.trunk.dpi, sc.L.dpi, sc.R.dpi))}`, lowRes(sc.trunk) || lowRes(sc.L) || lowRes(sc.R)),
  ].join('');
}

// ===== ⑤ 輸出印刷檔 =====
const printOpts = { waistbandVertical: false };     // 版片一律可以上下顛倒排（printLayout 的 allowFlip 預設開）
let barkBitmaps = null, exportWorker = null, exportUrl = null;
function currentLayout() {
  return printLayout(draftTrousers(state.options), state.allowance, { ...printOpts, width: VENDORS.wonder.width });
}
let previewRun = 0;
async function drawPrintPreview() {
  const run = ++previewRun;
  // 排料要算一兩秒：先顯示「計算中」讓畫面更新，再開始算；途中又改了設定就只畫最後一次
  live(document.getElementById('print-summary'), () => t('排料計算中…'));
  await new Promise(r => setTimeout(r, 30));
  if (run !== previewRun) return;
  const L = currentLayout(), v = VENDORS.wonder;
  const yards = Math.ceil(L.yards * 4) / 4;      // 以 1/4 碼為單位
  const mp = Math.round(L.width / 2.54 * v.dpi) * Math.round(L.length / 2.54 * v.dpi) / 1e6;
  document.getElementById('print-info').innerHTML = [
    ['布料', t(v.fabric)], ['布寬', `${v.width} cm`], ['檔案', `${v.format}・${v.dpi} dpi`],
    ['印刷長度', t('{len} cm（{yd} 碼）', { len: L.length.toFixed(1), yd: L.yards.toFixed(2) })],
    ['估價', t('約 NT${price}（{yd} 碼 × {ppy}）', { price: Math.round(yards * v.pricePerYard).toLocaleString(), yd: yards, ppy: v.pricePerYard })],
    ['圖檔大小', `${Math.round(L.width / 2.54 * v.dpi)} × ${Math.round(L.length / 2.54 * v.dpi)} px（${mp.toFixed(0)} MP）`],
    ['交期', t(v.leadTime)],
  ].map(([k, val]) => `<dt>${t(k)}</dt><dd>${val}</dd>`).join('');
  // 印刷圖案實際占的範圍（所有版片含縫份的外框，不含布邊留白與標題列）
  let ax0 = Infinity, ay0 = Infinity, ax1 = -Infinity, ay1 = -Infinity;
  for (const it of L.placed) for (const [x, y] of it.cut) { ax0 = Math.min(ax0, x); ay0 = Math.min(ay0, y); ax1 = Math.max(ax1, x); ay1 = Math.max(ay1, y); }
  const aw = ax1 - ax0, ah = ay1 - ay0, px = cm => Math.round(cm / 2.54 * v.dpi);
  live(document.getElementById('print-summary'), () => t('{size}　布寬 {w} cm × 長 {l} cm', { size: state.options.size, w: L.width, l: L.length.toFixed(1) }) +
    `　<span class="art">${t('印刷圖案實際範圍 {w} × {h} cm（{pw} × {ph} px・{dpi} dpi）', { w: aw.toFixed(1), h: ah.toFixed(1), pw: px(aw), ph: px(ah), dpi: v.dpi })}</span>` +
    `　<b class="yards">${t('用布約 {yd} 碼（以 {order} 碼訂購）', { yd: L.yards.toFixed(2), order: yards })}</b>`, true);

  const cv = document.getElementById('print-canvas');
  const wrap = document.getElementById('print-wrap');
  const s = Math.min((wrap.clientWidth - 20) / L.width, 6), dpr = window.devicePixelRatio || 1;
  cv.width = L.width * s * dpr; cv.height = L.length * s * dpr;
  cv.style.width = `${L.width * s}px`; cv.style.height = `${L.length * s}px`;
  const g = cv.getContext('2d');
  g.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
  g.fillStyle = '#fff'; g.fillRect(0, 0, L.width, L.length);
  if (barkImages && !barkBitmaps) {
    barkBitmaps = new Map(await Promise.all(barkImages.map(async im => [im.id, { im, bmp: await createImageBitmap(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height)) }])));
  }
  for (const it of L.placed) {
    g.save();
    g.beginPath(); it.cut.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.clip();
    const b = barkBitmaps?.get(it.id);
    if (b) {
      // 版片座標 → 排版座標：toPiece 的反函數（翻面／直放）
      const o = it.toPiece([0, 0]), ex = it.toPiece([1, 0]), ey = it.toPiece([0, 1]);
      const a = ex[0] - o[0], bb = ey[0] - o[0], c = ex[1] - o[1], d = ey[1] - o[1], det = a * d - bb * c;
      const ia = d / det, ib = -bb / det, ic = -c / det, id = a / det;
      g.transform(ia, ic, ib, id, -(ia * o[0] + ib * o[1]), -(ic * o[0] + id * o[1]));
      g.drawImage(b.bmp, b.im.x0, b.im.y0, b.im.w, b.im.h);
    } else { g.fillStyle = '#e8e1d6'; g.fill(); }
    g.restore();
    g.beginPath(); it.cut.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.lineWidth = 0.15; g.strokeStyle = '#555'; g.stroke();
    g.fillStyle = '#3a2a1c'; g.textBaseline = 'top';
    const lt = `${state.options.size} ${t(it.name)}`;
    g.font = '0.6px sans-serif';
    const lw = g.measureText(lt).width;
    if (it.labelW && lw > it.labelW) g.font = `${(0.6 * it.labelW / lw).toFixed(3)}px sans-serif`;
    g.fillText(lt, it.label[0], it.label[1]);
  }
  g.fillStyle = '#000'; g.fillRect(L.width - L.margin - 10, 1.2, 10, 0.4);
  g.font = '1.6px sans-serif'; g.fillText('10 cm', L.width - L.margin - 10, 1.8);
}

function startExport() {
  const status = document.getElementById('print-status'), btn = document.getElementById('print-export');
  if (!exportWorker) {
    exportWorker = new Worker(new URL('./barkWorker.js', import.meta.url), { type: 'module' });
    exportWorker.onmessage = e => {
      const m = e.data;
      if (m.type === 'export-progress') {
        const p = Math.round((m.f ?? 0) * 100);
        live(status, () => (m.phase === 'load' ? t('載入高解析樹皮貼圖…') : m.phase === 'grid' ? t('計算樹皮對應… {p}%', { p }) : t('產生印刷檔… {p}%', { p })));
      } else if (m.type === 'export-error') { live(status, () => t('輸出失敗：{msg}', { msg: m.message })); btn.disabled = false; }
      else if (m.type === 'export-done') {
        btn.disabled = false;
        if (exportUrl) URL.revokeObjectURL(exportUrl);
        exportUrl = URL.createObjectURL(m.blob);
        const name = `hidapants-${state.options.size}-wonder-150dpi.jpg`;
        const a = document.createElement('a'); a.href = exportUrl; a.download = name; a.click();
        const url = exportUrl;
        live(status, () => t('完成（{s} 秒）：{w} × {h} px、{mb} MB。', { s: (m.ms / 1000).toFixed(0), w: m.width, h: m.height, mb: (m.blob.size / 1e6).toFixed(1) }) +
          (m.hd ? t('樹皮貼圖：AI 放大版（{px} px）。', { px: m.texSize }) : `<span class="warn">${t('樹皮貼圖：原圖（{px} px），還沒做 AI 放大。', { px: m.texSize })}</span>`) +
          ` <a href="${url}" download="${name}">${t('再下載一次')}</a>`, true);
      }
    };
  }
  btn.disabled = true;
  live(status, () => t('準備中…'));
  exportWorker.postMessage({ lang: getLang(), type: 'export', size: state.options.size, options: state.options, placement, allowance: state.allowance, layoutOpts: printOpts, vendor: 'wonder', base: BASE, dir: trees.dir(), credit: trees.credit() });
}

async function showStep(step) {
  currentStep = step;
  const view = step === 'bark' || step === 'adjust' ? '3d' : step;
  document.querySelectorAll('.step[data-step]').forEach(b => b.classList.toggle('active', b.dataset.step === step));
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.dataset.view !== view; });
  document.getElementById('allowance-block').hidden = step !== 'pattern';
  document.getElementById('tree-block').hidden = step !== 'pattern';
  document.getElementById('bark-block').hidden = step !== 'bark' && step !== 'adjust';
  document.getElementById('adjust-block').hidden = step !== 'adjust';
  document.getElementById('print-block').hidden = step !== 'print';
  if (step === 'print') { updateBark(); drawPrintPreview(); }
  if (view === '3d' && !viewer) {
    const { PantsViewer } = await import('./viewer3d.js');
    viewer = new PantsViewer(document.getElementById('canvas3d'));
    window.hidaViewer = viewer;
    if (barkImages) viewer.setBarkImages(barkImages);
    render();
  }
  if (step === 'bark' || step === 'adjust') {
    document.getElementById('opt-surface').value = 'bark';
    viewer.setMode('bark');
    updateBark();
  }
  if (step === 'adjust') {
    // 調整時把樹擺出來對照
    const t = document.getElementById('opt-tree');
    if (!t.checked) { t.checked = true; await viewer.setTreeVisible(true, BASE, trees.dir()); }
    viewer.viewBoth();
    updateTreeMarkers();
  } else if (step === '3d' && viewer.mode === 'bark' && !barkImages) {
    document.getElementById('opt-surface').value = 'grid';
    viewer.setMode('grid');
  }
}
document.querySelectorAll('.step[data-step]').forEach(b => b.addEventListener('click', () => showStep(b.dataset.step)));
document.querySelectorAll('[data-cam]').forEach(b => b.addEventListener('click', () => viewer?.view(b.dataset.cam)));
document.getElementById('opt-sim').addEventListener('change', () => { simKey = ''; render(); });
document.getElementById('opt-body').addEventListener('change', e => viewer?.setBodyVisible(e.target.checked));
document.getElementById('resim').addEventListener('click', () => update3d(draftTrousers(state.options), true));
document.getElementById('opt-surface').addEventListener('change', e => {
  viewer?.setMode(e.target.value);
  if (e.target.value === 'bark') updateBark();
});
document.getElementById('opt-tree').addEventListener('change', e => viewer?.setTreeVisible(e.target.checked, BASE, trees.dir()));
document.getElementById('bark-swap').addEventListener('change', e => { placement.swapLegs = e.target.checked; updateTreeMarkers(); updateBark(); });

// ===== ④ 調整花紋：滑桿 =====
const adjustForm = document.getElementById('adjust');
const fmt = { rotate: v => `${v}°`, shift: v => `${v > 0 ? '+' : ''}${v} cm`, zoom: v => `${Math.round(v * 100)}%`, blend: v => `±${v} cm` };
function syncAdjust() {
  for (const inp of adjustForm.querySelectorAll('input')) {
    inp.value = placement[inp.name];
    adjustForm.querySelector(`output[data-for="${inp.name}"]`).textContent = fmt[inp.name](placement[inp.name]);
  }
  document.getElementById('bark-swap').checked = placement.swapLegs;
}
let adjustTimer = 0;
adjustForm.addEventListener('input', e => {
  placement[e.target.name] = parseFloat(e.target.value);
  syncAdjust();
  updateTreeMarkers();                      // 樹上的標記馬上跟著動
  clearTimeout(adjustTimer);
  adjustTimer = setTimeout(updateBark, 150);   // 停下來 0.15 秒才重算花紋
});
document.getElementById('print-export').addEventListener('click', startExport);
document.getElementById('print-wb-vertical').addEventListener('change', e => { printOpts.waistbandVertical = e.target.checked; drawPrintPreview(); });
window.addEventListener('resize', () => { if (currentStep === 'print') drawPrintPreview(); });
document.getElementById('adjust-reset').addEventListener('click', () => {
  Object.assign(placement, PLACEMENT_DEFAULT);
  syncAdjust(); updateTreeMarkers(); updateBark();
});
syncAdjust();

// ===== 語言切換（右上角）=====
const langBox = document.getElementById('lang');
langBox.innerHTML = LANGS.map(([k, label]) => `<button type="button" data-lang="${k}">${label}</button>`).join('');
const markLang = () => langBox.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.lang === getLang()));
langBox.addEventListener('click', e => { if (e.target.dataset.lang) setLang(e.target.dataset.lang); });
onLangChange(() => {
  markLang();
  syncAdjust();
  render();
  if (barkStats && barkScales) showBarkStats(barkStats, barkScales);
  updateTreeMarkers();
  if (currentStep === 'print') drawPrintPreview();
});
applyStatic();
markLang();

buildSizePicker();
buildNumberForm(document.getElementById('fit'), [['lengthAdjust', '褲長增減']], state.options);
buildNumberForm(document.getElementById('allowance'), ALLOWANCE_FIELDS, state.allowance);
render();
if (location.hash === '#3d') showStep('3d');
if (location.hash === '#bark') showStep('bark');
if (location.hash === '#adjust') showStep('adjust');
if (location.hash === '#print') showStep('print');
