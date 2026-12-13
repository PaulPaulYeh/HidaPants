// ① 的「樹枝掃描」面板：選樹、預覽、上傳新的樹（存在這個瀏覽器裡）。
// 讀檔與分析的程式（treeImport.js，含 Three.js 的讀檔器）用到時才載入。

import { t as tr, pick, live, onLangChange, getLang } from './i18n.js';
import { treeFetch } from './treeStore.js';

const KEY_TREE = 'hidapants.tree';
const $ = id => document.getElementById(id);
const ti = () => import('./treeImport.js');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function initTreePanel({ base, onChange }) {
  let list = [], currentId = localStorage.getItem(KEY_TREE) || 'default', busy = false;
  const cache = new Map();      // dir → { bin, pixels } 預覽用

  const current = () => list.find(t => t.id === currentId) ?? list[0] ?? null;
  const status = (fn, isBusy = false) => { live($('tree-status'), typeof fn === 'function' ? fn : () => fn, true); $('tree-status').classList.toggle('busy', isBusy); };
  const nameOf = t => pick(t?.names) || t?.name || '';
  const fillSelect = () => {
    $('tree-select').innerHTML = list.map(t => `<option value="${t.id}">${esc(nameOf(t))}</option>`).join('')
      || `<option value="">${tr('（還沒有樹，請上傳）')}</option>`;
    $('tree-select').value = currentId;
  };

  async function refresh(selectId) {
    const { listTrees } = await ti();
    list = await listTrees(base);
    if (selectId) currentId = selectId;
    if (!list.some(t => t.id === currentId)) currentId = list[0]?.id ?? 'default';
    fillSelect();
    showInfo();
  }

  function select(id) {
    if (id === currentId && list.length) return;
    currentId = id;
    localStorage.setItem(KEY_TREE, id);
    $('tree-select').value = id;
    showInfo();
    onChange(current());
  }

  // 授權標示（CC 要求：作品名、作者、出處、授權、有沒有修改）
  function creditLine(c) {
    const a = (href, text) => (href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
    return `${tr('掃描：')}${a(c.url, c.title ? `「${c.title}」` : c.author || c.url)}${c.title && c.author ? ` by ${esc(c.author)}` : ''}` +
      `${c.site ? `（${esc(c.site)}）` : ''}${c.license ? `・${a(c.licenseUrl, c.license)}` : ''}` +
      (c.changes ? `<br>${tr('本站修改：{changes}', { changes: esc(tr(c.changes)) })}` : '') +
      (/NonCommercial|NC/.test(c.license ?? '') ? `<br><span class="warn">${tr('授權不可商用：要販售褲子，先取得作者同意。')}</span>` : '');
  }

  // 「著作權・授權」視窗的內容
  function creditsHtml() {
    const trees = list.filter(t => t.builtin && t.meta?.credit)
      .map(t => `<li><b>${esc(nameOf(t))}</b><br>${creditLine(t.meta.credit)}</li>`).join('');
    const sa = list.some(t => t.builtin && /SA\b|ShareAlike/.test(t.meta?.credit?.license ?? ''));
    return `<h3>${tr('樹的 3D 掃描')}</h3><ul>${trees}</ul>` +
      (sa ? `<p class="note">${tr('依「相同方式分享（SA）」條款，本站整理後的這些模型與貼圖，同樣以 CC BY-NC-SA 4.0 提供。')}</p>` : '') +
      `<p class="note">${tr('印刷檔的標題列也會印上所用樹的出處與授權。')}</p>` +
      `<h3>${tr('使用的軟體')}</h3><ul>` +
      `<li><a href="https://threejs.org/" target="_blank" rel="noopener">three.js</a>・MIT License</li>` +
      `<li><a href="https://github.com/mapbox/delaunator" target="_blank" rel="noopener">Delaunator</a>・ISC License</li>` +
      `<li><a href="https://github.com/xinntao/Real-ESRGAN" target="_blank" rel="noopener">Real-ESRGAN</a>・BSD 3-Clause License（${tr('樹皮貼圖 AI 放大，只在製作時使用')}）</li>` +
      `</ul>`;
  }

  function creditOf(m) {
    const c = m?.credit;
    return c ? `${c.title ? `「${c.title}」` : ''}${c.author ?? ''}${c.license ? `／${c.license}` : ''}${c.site ? `（${c.site}）` : ''}${c.url ? ` ${c.url}` : ''}` : '';
  }

  function showInfo() {
    const t = current();
    $('tree-delete').hidden = !t || t.builtin;
    if (!t) { $('tree-info').innerHTML = ''; $('tree-license').innerHTML = ''; drawPreview(null); return; }
    const m = t.meta, f = v => v.toFixed(0);
    const rows = [
      ['樹幹 → 腰臀', `${f(m.trunkTop)} cm`],
      ['粗枝 → 左腳', `${f(-m.legEnd.L)} cm`],
      ['細枝 → 右腳', `${f(-m.legEnd.R)} cm`],
      ['掃描貼圖解析度', `${m.pxPerCm} px/cm`],
      ['三角形', m.triangles.toLocaleString()],
    ];
    if (m.prep?.by === 'web') rows.push(['自動判斷', tr('方向 {axis}・單位 {unit}', { axis: String(m.prep.axis).replace('主軸', tr('主軸')), unit: tr({ m: '公尺', cm: '公分', mm: '公釐' }[m.prep.unit]) }) + (m.prep.ground ? tr('・有地面') : '')]);
    $('tree-info').innerHTML = rows.map(([k, v]) => `<dt>${tr(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const c = m.credit;
    $('tree-license').innerHTML = c ? creditLine(c) : (m.source ? tr('來源檔：{src}', { src: esc(m.source) }) : '');
    drawPreview(t);
  }

  // 預覽：正面看倒過來的樹（= 褲子的樣子），標出腰、胯下、褲口
  async function drawPreview(t) {
    const cv = $('tree-preview'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    if (!t) return;
    let d = cache.get(t.dir);
    if (!d) {
      const [bin, bmp] = await Promise.all([
        treeFetch(base, t.dir, 'tree.bin').then(r => r.arrayBuffer()),
        treeFetch(base, t.dir, 'bark.jpg').then(r => r.blob()).then(b => createImageBitmap(b, { resizeWidth: 256, resizeHeight: 256 })),
      ]);
      const c = new OffscreenCanvas(256, 256), cg = c.getContext('2d');
      cg.drawImage(bmp, 0, 0);
      d = { bin, px: cg.getImageData(0, 0, 256, 256).data };
      cache.set(t.dir, d);
    }
    if (current() !== t) return;
    const n = new Uint32Array(d.bin, 0, 1)[0], P = new Float32Array(d.bin, 4, n * 9), U = new Float32Array(d.bin, 4 + n * 36, n * 6);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n * 9; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
    const s = Math.min((W - 90) / (x1 - x0), (H - 30) / (y1 - y0));
    const ox = 20 + (W - 90 - (x1 - x0) * s) / 2 - x0 * s, oy = 15 + y1 * s;
    const sx = x => ox + x * s, sy = y => oy - y * s;
    // 由後往前畫（正面 = +Z 朝向我們）
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => (P[9 * a + 2] + P[9 * a + 5] + P[9 * a + 8]) - (P[9 * b + 2] + P[9 * b + 5] + P[9 * b + 8]));
    for (const k of order) {
      const p = 9 * k, u = (U[6 * k] + U[6 * k + 2] + U[6 * k + 4]) / 3, v = (U[6 * k + 1] + U[6 * k + 3] + U[6 * k + 5]) / 3;
      const q = (Math.min(255, Math.max(0, Math.floor((1 - v) * 256))) * 256 + Math.min(255, Math.max(0, Math.floor(u * 256)))) * 4;
      g.fillStyle = `rgb(${d.px[q]},${d.px[q + 1]},${d.px[q + 2]})`;
      g.beginPath(); g.moveTo(sx(P[p]), sy(P[p + 1])); g.lineTo(sx(P[p + 3]), sy(P[p + 4])); g.lineTo(sx(P[p + 6]), sy(P[p + 7])); g.closePath();
      g.fill();
    }
    const m = t.meta;
    const line = (y, color, text) => {
      g.strokeStyle = color; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.beginPath(); g.moveTo(10, sy(y)); g.lineTo(W - 70, sy(y)); g.stroke(); g.setLineDash([]);
      g.fillStyle = color; g.font = '600 20px "Noto Sans TC", sans-serif'; g.textBaseline = 'middle';
      g.fillText(text, W - 64, sy(y));
    };
    line(m.trunkTop, '#2f6db3', tr('腰'));
    line(0, '#c0392b', tr('胯下'));
    line((m.legEnd.L + m.legEnd.R) / 2, '#2e7d4f', tr('褲口'));
  }

  // ---- 上傳 ----
  async function importEntries(entries, name, extra = {}) {
    const { loadScan, prepareInWorker, saveTree } = await ti();
    status(() => tr('讀取模型與貼圖…'), true);
    const scan = await loadScan(entries);
    status(() => tr('分析樹形（找分岔、轉成褲子方向）…'), true);
    const opts = Object.fromEntries(new FormData($('tree-opts')));
    const r = await prepareInWorker(scan, { ...opts, name, source: scan.source, lang: getLang() }, f => status(() => tr('分析樹形… {p}%', { p: Math.round(f * 100) }), true));
    const meta = { ...r.meta, ...extra, name };
    status(() => tr('存檔…'), true);
    const id = await saveTree(base, meta, r.bin, scan.texture.blob);
    await refresh();
    select(id);
    const warn = [...scan.warnings, ...r.report.warnings];
    status(() => tr('已加入「{name}」：分岔在離樹幹端 {cm} cm 處，保留 {kept} / {total} 個三角形。', { name: esc(name), cm: r.report.trunkRun.toFixed(0), kept: r.report.kept.toLocaleString(), total: r.report.total.toLocaleString() }) +
      (warn.length ? `<br><span class="warn">${warn.map(esc).join('<br>')}</span>` : '') +
      '<br>' + tr('到 ③ 看樹皮貼在褲子上的樣子；如果左右或正面不對，在 ④ 調整。'));
  }

  async function run(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { const msg = esc(tr(String(e.message ?? e))); status(() => `<span class="warn">${msg}</span>`); console.error(e); } finally { busy = false; }
  }

  function fromFiles(files) {
    const entries = [...files].map(f => ({ name: f.webkitRelativePath || f.name, blob: f }));
    if (!entries.length) return;
    const main = entries.find(e => /\.(zip|obj|glb|gltf)$/i.test(e.name)) ?? entries[0];
    const name = main.name.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    run(() => importEntries(entries, name));
  }

  // ---- 事件 ----
  $('tree-select').addEventListener('change', e => select(e.target.value));
  $('tree-file').addEventListener('change', e => { fromFiles(e.target.files); e.target.value = ''; });
  const drop = $('tree-drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); fromFiles(e.dataTransfer.files); });
  $('tree-delete').addEventListener('click', () => run(async () => {
    const t = current();
    if (!t || t.builtin || !confirm(tr('刪除「{name}」？（只會刪掉存在這個瀏覽器裡的資料）', { name: nameOf(t) }))) return;
    const { deleteTree } = await ti();
    await deleteTree(base, t.id);
    cache.delete(t.dir);
    await refresh();
    localStorage.setItem(KEY_TREE, currentId);
    onChange(current());
    status(() => tr('已刪除「{name}」', { name: esc(nameOf(t)) }));
  }));

  onLangChange(() => { fillSelect(); showInfo(); });
  const ready = refresh();
  return {
    ready,
    current,
    creditsHtml,
    dir: () => current()?.dir ?? 'tree/',
    name: () => nameOf(current()),
    credit: () => { const t = current(); if (!t) return ''; const c = creditOf(t.meta); return c ? tr('樹：{name}（{credit}）', { name: nameOf(t), credit: c }) : tr('樹：{name}', { name: nameOf(t) }); },
  };
}
