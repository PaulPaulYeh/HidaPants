// 輸出印刷檔：整塊布（布寬 × 排版長度）一列一列產生像素，直接送進串流 JPEG 編碼器。
//
// 每片版片先用粗網格（每 1/6 公分）算好「這一點對到樹皮貼圖的哪裡」；
// 印刷解析度的像素就在網格內內插。只有網格四角跨過貼圖的接縫（貼圖座標跳很遠）時才逐點精算。
// 版片外面留白，裁切線畫成細灰線，版片下方印名稱，最上面印尺寸資訊與 10 cm 比例尺（印好可以量來確認比例）。

import { JpegStream } from './jpegEncoder.js';
import { makePieceUV } from './barkRender.js';
import { t } from './i18n.js';

const GRID = 6;          // 粗網格：每公分幾格
const UV_JUMP = 14 / 4096;   // 四角貼圖座標差超過這個就當作跨接縫

// 印刷圖座標 → 版片座標的仿射係數（toPiece 是線性的，取三點解出來，省掉每個像素建立陣列）
function affineOf(toPiece) {
  const o = toPiece([0, 0]), ex = toPiece([1, 0]), ey = toPiece([0, 1]);
  return [ex[0] - o[0], ey[0] - o[0], o[0], ex[1] - o[1], ey[1] - o[1], o[1]];
}

function coarseGrid(item, uvAt) {
  const pc = item.cut.map(item.toPiece);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pc) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 -= 0.5; y0 -= 0.5;
  const nx = Math.ceil((x1 - x0 + 0.5) * GRID) + 2, ny = Math.ceil((y1 - y0 + 0.5) * GRID) + 2;
  const U = new Float32Array(nx * ny), V = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    let prev = null;
    for (let i = 0; i < nx; i++) {
      const r = uvAt(item.id, x0 + i / GRID, y0 + j / GRID, prev);
      prev = r.prev;
      U[j * nx + i] = r.uv[0]; V[j * nx + i] = r.uv[1];
    }
  }
  return { x0, y0, nx, ny, U, V };
}

// 多邊形與水平線的交點 → 由左到右的區間
function spans(poly, Y) {
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    if ((ay > Y) !== (by > Y)) xs.push(ax + ((Y - ay) * (bx - ax)) / (by - ay));
  }
  xs.sort((a, b) => a - b);
  const out = [];
  for (let k = 0; k + 1 < xs.length; k += 2) out.push([xs[k], xs[k + 1]]);
  return out;
}

// makeLabel(text, heightPx) → { w, h, data: RGBA }（在 worker 用 OffscreenCanvas 畫字；沒有就不印字）
export function exportPrint({ draft, tree, sample, layout, placement = {}, dpi = 150, quality = 92, makeLabel, header = '', onProgress }) {
  const ppc = dpi / 2.54;
  const Wp = Math.round(layout.width * ppc), Hp = Math.round(layout.length * ppc);
  const uvAt = makePieceUV(draft, tree, placement);
  const items = layout.placed.map(it => ({ ...it, A: affineOf(it.toPiece) }));

  // 1. 粗網格（約占總時間的一部分，回報進度）
  items.forEach((it, k) => { it.grid = coarseGrid(it, uvAt); onProgress?.({ phase: 'grid', f: (k + 1) / items.length }); });

  // 2. 裁切線：沿外框每半個像素取一點，依列分組
  for (const it of items) {
    const rows = new Map(), P = it.cut;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * ppc * 2));
      for (let s = 0; s <= n; s++) {
        const X = (a[0] + ((b[0] - a[0]) * s) / n) * ppc, Y = (a[1] + ((b[1] - a[1]) * s) / n) * ppc;
        const r = Math.floor(Y);
        for (let dr = -1; dr <= 1; dr++) { if (!rows.has(r + dr)) rows.set(r + dr, []); rows.get(r + dr).push(Math.floor(X)); }
      }
    }
    it.lineRows = rows;
  }

  // 3. 文字與比例尺（疊在留白處）
  const overlays = [];
  if (makeLabel) {
    const lh = Math.round(0.6 * ppc);
    for (const it of items) {
      const lb = makeLabel(t('{size} {name}　正面朝上・布紋 ↕', { size: draft.options.size, name: t(it.name) }), lh, (it.labelW ?? Infinity) * ppc);
      overlays.push({ x: Math.round(it.label[0] * ppc), y: Math.round(it.label[1] * ppc), ...lb });
    }
    if (header) { const hb = makeLabel(header, Math.round(0.9 * ppc)); overlays.push({ x: Math.round(layout.margin * ppc), y: Math.round(0.6 * ppc), ...hb }); }
  }
  const bar = { x0: Math.round((layout.width - layout.margin - 10) * ppc), x1: Math.round((layout.width - layout.margin) * ppc), y0: Math.round(1.2 * ppc), y1: Math.round(1.6 * ppc) };

  const enc = new JpegStream(Wp, Hp, { quality, dpi });
  const STRIP = 16, rgb = new Uint8Array(Wp * STRIP * 3);
  let exact = 0, total = 0;
  for (let py0 = 0; py0 < Hp; py0 += STRIP) {
    const n = Math.min(STRIP, Hp - py0);
    rgb.fill(255);
    for (let r = 0; r < n; r++) {
      const py = py0 + r, Y = (py + 0.5) / ppc, rowOff = r * Wp * 3;
      for (const it of items) {
        if (Y < it.box.y0 - 0.1 || Y > it.box.y1 + 0.1) continue;
        const [a, b, c, d, e, f] = it.A, g = it.grid;
        let prev = null;
        for (const [sx0, sx1] of spans(it.cut, Y)) {
          const p0 = Math.max(0, Math.ceil(sx0 * ppc - 0.5)), p1 = Math.min(Wp - 1, Math.floor(sx1 * ppc - 0.5));
          for (let px = p0; px <= p1; px++) {
            const X = (px + 0.5) / ppc;
            const x = a * X + b * Y + c, y = d * X + e * Y + f;
            const gx = (x - g.x0) * GRID, gy = (y - g.y0) * GRID;
            const i = Math.min(g.nx - 2, Math.max(0, Math.floor(gx))), j = Math.min(g.ny - 2, Math.max(0, Math.floor(gy)));
            const fx = gx - i, fy = gy - j, k00 = j * g.nx + i, k10 = k00 + 1, k01 = k00 + g.nx, k11 = k01 + 1;
            const U = g.U, V = g.V;
            let u, v;
            const jump = Math.max(Math.abs(U[k10] - U[k00]), Math.abs(U[k01] - U[k00]), Math.abs(U[k11] - U[k00]),
              Math.abs(V[k10] - V[k00]), Math.abs(V[k01] - V[k00]), Math.abs(V[k11] - V[k00]));
            total++;
            if (jump < UV_JUMP) {
              const ut = U[k00] + (U[k10] - U[k00]) * fx, ub = U[k01] + (U[k11] - U[k01]) * fx;
              const vt = V[k00] + (V[k10] - V[k00]) * fx, vb = V[k01] + (V[k11] - V[k01]) * fx;
              u = ut + (ub - ut) * fy; v = vt + (vb - vt) * fy;
              prev = null;
            } else {
              const res = uvAt(it.id, x, y, prev);   // 跨貼圖接縫：逐點精算
              prev = res.prev; u = res.uv[0]; v = res.uv[1]; exact++;
            }
            const col = sample(u, v), o = rowOff + px * 3;
            rgb[o] = col[0]; rgb[o + 1] = col[1]; rgb[o + 2] = col[2];
          }
        }
        // 裁切線（深灰、約 0.5 mm 寬）
        const line = it.lineRows.get(py);
        if (line) for (const lx of line) for (let dx = -1; dx <= 1; dx++) {
          const x = lx + dx;
          if (x >= 0 && x < Wp) { const o = rowOff + x * 3; rgb[o] = rgb[o + 1] = rgb[o + 2] = 70; }
        }
      }
      // 比例尺 10 cm
      if (py >= bar.y0 && py < bar.y1) rgb.fill(0, rowOff + bar.x0 * 3, rowOff + bar.x1 * 3);
      // 文字（依透明度疊上去）
      for (const ov of overlays) {
        const ly = py - ov.y;
        if (ly < 0 || ly >= ov.h) continue;
        for (let lx = 0; lx < ov.w; lx++) {
          const x = ov.x + lx;
          if (x < 0 || x >= Wp) continue;
          const s = (ly * ov.w + lx) * 4, al = ov.data[s + 3] / 255;
          if (al === 0) continue;
          const o = rowOff + x * 3;
          for (let ch = 0; ch < 3; ch++) rgb[o + ch] = rgb[o + ch] * (1 - al) + ov.data[s + ch] * al;
        }
      }
    }
    enc.writeRows(rgb, n);
    if ((py0 / STRIP) % 8 === 0) onProgress?.({ phase: 'print', f: (py0 + n) / Hp });
  }
  const chunks = enc.finish();
  return { chunks, width: Wp, height: Hp, exactRatio: exact / Math.max(1, total) };
}
