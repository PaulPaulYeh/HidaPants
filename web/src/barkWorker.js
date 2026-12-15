// 背景計算樹皮貼圖：第一次執行時載入樹的資料（public/tree/），之後每次依尺寸與擺放位置重新印到版片上。
import { draftTrousers } from './pattern.js';
import { loadTree } from './barkMap.js';
import { renderBark, barkScales } from './barkRender.js';
import { printLayout, VENDORS } from './printLayout.js';
import { exportPrint } from './printExport.js';
import { t, useLang } from './i18n.js';
import { treeFetch } from './treeStore.js';

let tree = null, texture = null, hdTexture = null, runId = 0, treeDir = null;

// dir：樹的資料夾（預設的樹是 tree/，預選木頭是 presets/<id>/，上傳的樹是 local/<id>/ 存在瀏覽器裡）；換樹時重新載入
async function ensureTree(base, dir = 'tree/') {
  if (tree && treeDir === base + dir) return;
  tree = null; hdTexture = null;
  const [meta, bin, img] = await Promise.all([
    treeFetch(base, dir, 'tree.json').then(r => { if (!r.ok) throw new Error(t('找不到 {dir}tree.json', { dir })); return r.json(); }),
    treeFetch(base, dir, 'tree.bin').then(r => r.arrayBuffer()),
    treeFetch(base, dir, 'bark.jpg').then(r => r.blob()).then(b => createImageBitmap(b)),
  ]);
  treeDir = base + dir;
  tree = loadTree(meta, bin);
  const c = new OffscreenCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  texture = { w: img.width, h: img.height, data: g.getImageData(0, 0, img.width, img.height).data };
}

// 印刷用的高解析貼圖：tools/upscale_bark.py 做好的 bark_hd.jpg；沒有就用原圖
async function ensureHD(base, dir = 'tree/') {
  if (hdTexture) return hdTexture;
  const r = await treeFetch(base, dir, 'bark_hd.jpg');
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('image')) return { ...texture, hd: false };
  const img = await createImageBitmap(await r.blob());
  const c = new OffscreenCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  hdTexture = { w: img.width, h: img.height, data: g.getImageData(0, 0, img.width, img.height).data, hd: true };
  return hdTexture;
}

// 雙線性取樣（u 向右、v 向上，OBJ 的貼圖座標）
const sample = (u, v) => sampleFrom(texture, u, v);
function sampleFrom(tex, u, v) {
  const { w, h, data } = tex;
  const x = Math.min(w - 1.001, Math.max(0, u * w - 0.5)), y = Math.min(h - 1.001, Math.max(0, (1 - v) * h - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const k00 = (y0 * w + x0) * 4, k10 = k00 + 4, k01 = k00 + w * 4, k11 = k01 + 4;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const a = data[k00 + c] + (data[k10 + c] - data[k00 + c]) * fx;
    const b = data[k01 + c] + (data[k11 + c] - data[k01 + c]) * fx;
    out[c] = a + (b - a) * fy;
  }
  return out;
}

// 文字標籤（OffscreenCanvas 畫字）→ RGBA
function makeLabel(text, heightPx, maxWidthPx = Infinity) {
  const fam = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
  const m = new OffscreenCanvas(10, 10).getContext('2d');
  let size = Math.round(heightPx * 0.8);
  m.font = `${size}px ${fam}`;
  const tw = m.measureText(text).width + 4;
  if (tw > maxWidthPx) size = Math.max(8, Math.floor(size * maxWidthPx / tw));     // 標籤區比字窄：字縮小
  const font = `${size}px ${fam}`;
  m.font = font;
  const w = Math.ceil(m.measureText(text).width) + 4, h = Math.ceil(heightPx);
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.font = font; g.fillStyle = '#3a2a1c'; g.textBaseline = 'middle';
  g.fillText(text, 2, h / 2);
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}

async function runExport(e) {
  const { size, options = {}, placement = {}, allowance = {}, layoutOpts = {}, vendor = 'wonder', base = '/', dir, credit = '', lang } = e.data;
  useLang(lang);
  const id = ++runId;
  try {
    await ensureTree(base, dir);
    self.postMessage({ type: 'export-progress', id, phase: 'load', f: 0 });
    const tex = await ensureHD(base, dir);
    const draft = draftTrousers({ ...options, size });
    const layout = printLayout(draft, allowance, { ...layoutOpts, width: VENDORS[vendor].width });
    const v = VENDORS[vendor];
    const t0 = performance.now();
    const header = t('HidaPants 樹皮褲 {size}　{vendor}　{dpi} dpi　布寬 {w} cm × 長 {l} cm　右上黑線 = 10 cm', { size, vendor: t(v.name), dpi: v.dpi, w: v.width, l: layout.length.toFixed(1) }) + (credit ? `　${credit}` : '');
    const r = exportPrint({
      draft, tree, layout, placement, dpi: v.dpi, makeLabel, header,
      sample: (u, vv) => sampleFrom(tex, u, vv),
      onProgress: p => self.postMessage({ type: 'export-progress', id, ...p }),
    });
    const blob = new Blob(r.chunks, { type: 'image/jpeg' });
    self.postMessage({ type: 'export-done', id, blob, width: r.width, height: r.height, length: layout.length, hd: tex.hd, texSize: tex.w, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ type: 'export-error', id, message: String(err.message ?? err) });
  }
}

self.onmessage = async e => {
  if (e.data.type === 'export') return runExport(e);
  const { size, options = {}, placement = {}, ppc = 2.5, base = '/', dir, lang } = e.data;
  useLang(lang);
  const id = ++runId;
  try {
    await ensureTree(base, dir);
    if (id !== runId) return;
    const draft = draftTrousers({ ...options, size });
    // 兩段：先粗略（很快看到結果），再細緻（近看不會有格子）
    const passes = Array.isArray(ppc) ? ppc : [ppc];
    for (let k = 0; k < passes.length; k++) {
      const t0 = performance.now();
      const images = renderBark(draft, tree, sample, {
        ppc: passes[k], placement,
        onProgress: f => self.postMessage({ type: 'progress', id, f, pass: k, passes: passes.length }),
      });
      if (id !== runId) return;
      self.postMessage({ type: 'done', id, final: k === passes.length - 1, images, ms: performance.now() - t0, stats: barkStats(), scales: barkScales(draft, tree, placement) }, images.map(i => i.data.buffer));
      await new Promise(r => setTimeout(r, 0));      // 讓新的請求有機會進來
      if (id !== runId) return;
    }
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String(err.message ?? err) });
  }
};

// 給面板看的數字：樹的尺寸
function barkStats() {
  const m = tree.meta, sk = tree.skeleton;
  const circ = (kind, y) => 2 * Math.PI * sk.at(kind, y)[2];
  return {
    trunkLength: m.trunkTop, legLength: { L: -m.legEnd.L, R: -m.legEnd.R },
    trunkCirc: circ('all', m.trunkTop * 0.5), legCirc: { L: circ('L', m.legEnd.L * 0.3), R: circ('R', m.legEnd.R * 0.3) },
    pxPerCm: m.pxPerCm ?? 28,
    // 給 3D 樹上的標記用：各段中間高度的中心與半徑
    rings: { trunk: sk.at('all', m.trunkTop * 0.5), L: sk.at('L', m.legEnd.L * 0.5), R: sk.at('R', m.legEnd.R * 0.5) },
    trunkTop: tree.trunkTop, legEnd: tree.legEnd,
  };
}
