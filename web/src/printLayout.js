// 印刷排版：把有樹皮的版片（褲身、腰頭、側袋布、扣環）排在布寬內（布紋方向 = 布的長度方向，版片只能直放或轉 180°），算出要印多長。
// 每片都是「布的正面朝上」看到的樣子：右前片與左後片在版片座標裡是左右相反的，要翻過來印。

import { seamAllowance } from './pattern.js';

export const PRINT_PIECES = [
  { id: 'front-L', pieceId: 'front', name: '左前片', flip: false },
  { id: 'front-R', pieceId: 'front', name: '右前片', flip: true },
  { id: 'back-L', pieceId: 'back', name: '左後片', flip: true },
  { id: 'back-R', pieceId: 'back', name: '右後片', flip: false },
  { id: 'waistband', pieceId: 'waistband', name: '腰頭', flip: false },
  // 小配件（排在大片旁邊的空位）。袋布的版片座標是往褲子裡面延伸，與所接的褲身左右相反
  { id: 'sideBag-FL', pieceId: 'sideBag', name: '左側袋布（前）', flip: true, small: true },
  { id: 'sideBag-BL', pieceId: 'sideBag', name: '左側袋布（後）', flip: false, small: true },
  { id: 'sideBag-FR', pieceId: 'sideBag', name: '右側袋布（前）', flip: false, small: true },
  { id: 'sideBag-BR', pieceId: 'sideBag', name: '右側袋布（後）', flip: true, small: true },
  { id: 'loop-L', pieceId: 'loop', name: '左扣環', flip: false, small: true },
  { id: 'loop-R', pieceId: 'loop', name: '右扣環', flip: true, small: true },
];

export const VENDORS = {
  wonder: {
    name: 'Wonder 昇華轉印', fabric: '88% 聚酯纖維 / 12% LYCRA 針織', width: 152, dpi: 150, format: 'JPG・RGB',
    pricePerYard: 316, leadTime: '約 8 個工作天',
  },
};

const YARD = 91.44;

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// 排列：架子式（一排一排），5 片大的所有順序都試一次，小配件疊成直欄塞進各排右邊剩下的空位（不加高那一排），塞不下才另開一排；取最短的
// opts.waistbandVertical：腰頭直放（四面彈的布可以，能省一排）
export function printLayout(draft, allowance, { width = 152, margin = 1.5, gap = 2, labelGap = 2.5, header = 4, waistbandVertical = false } = {}) {
  const items = PRINT_PIECES.map(p => {
    const piece = draft.pieces.find(q => q.id === p.pieceId);
    const rot = p.id === 'waistband' && waistbandVertical;
    // 版片座標 → 擺放前的「布面」座標（翻面、直放）
    const toFace = ([x, y]) => {
      let u = p.flip ? -x : x, v = y;
      if (rot) [u, v] = [v, -u];
      return [u, v];
    };
    const cut = seamAllowance(piece, allowance).map(toFace);
    return { ...p, rot, toFace, cut, box: bbox(cut) };
  });

  const usable = width - 2 * margin;
  let best = null;
  const perms = arr => (arr.length <= 1 ? [arr] : arr.flatMap((a, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map(r => [a, ...r])));
  for (const it of items) if (it.box.w > usable) return { error: `${it.name} 寬 ${it.box.w.toFixed(1)} cm，超過布寬` };
  const big = items.filter(it => !it.small);
  const small = items.filter(it => it.small).sort((a, b) => b.box.h - a.box.h);
  for (const order of perms(big)) {
    // 每一排：slots = [{ it, x, oy }]（x 從布邊算、oy 是在這一排裡往下的距離），cols = 小配件疊成的直欄
    const rows = [];
    let row = null;
    const newRow = () => { row = { slots: [], w: -gap, h: 0, cols: [] }; rows.push(row); };
    for (const it of order) {
      if (!row || row.w + gap + it.box.w > usable) newRow();
      row.cols.push({ x: row.w + gap, w: it.box.w, used: it.box.h });   // 大片下面的空位也能疊小配件
      row.slots.push({ it, x: row.w + gap, oy: 0 }); row.w += gap + it.box.w; row.h = Math.max(row.h, it.box.h);
    }
    let extra = null;
    const stack = (r, c, it) => {
      const oy = c.used + labelGap;
      r.slots.push({ it, x: c.x, oy }); c.used = oy + it.box.h; r.h = Math.max(r.h, c.used);
    };
    const addCol = (r, it) => {
      const x = r.w + gap;
      r.cols.push({ x, w: it.box.w, used: it.box.h });
      r.slots.push({ it, x, oy: 0 }); r.w += gap + it.box.w; r.h = Math.max(r.h, it.box.h);
    };
    for (const it of small) {
      // 1. 不加高任何一排：疊在某一欄下面，或在右邊空位開新欄
      let c = null;
      const r1 = rows.find(r => (c = r.cols.find(c => it.box.w <= c.w && c.used + labelGap + it.box.h <= r.h)));
      if (r1) { stack(r1, c, it); continue; }
      const r2 = rows.find(r => r.w + gap + it.box.w <= usable && it.box.h <= r.h);
      if (r2) { addCol(r2, it); continue; }
      // 2. 額外那一排：先往右排，排滿再往下疊（挑最矮的一欄）
      if (extra && extra.w + gap + it.box.w <= usable) { addCol(extra, it); continue; }
      const low = extra?.cols.filter(c => it.box.w <= c.w).sort((a, b) => a.used - b.used)[0];
      if (low) { stack(extra, low, it); continue; }
      extra = { slots: [], w: -gap, h: 0, cols: [] }; rows.push(extra);
      addCol(extra, it);
    }
    const length = header + rows.reduce((s, r) => s + r.h + labelGap, 0) + margin;
    if (!best || length < best.length - 1e-6) best = { rows, length };
  }

  // 每片的位置：布面座標 → 整張印刷圖的座標（公分，左上角為原點）
  const placed = [];
  let y = header;
  for (const r of best.rows) {
    for (const { it, x: sx, oy } of r.slots) {
      const x = margin + sx, top = y + oy;
      const dx = x - it.box.x0, dy = top - it.box.y0;
      placed.push({
        id: it.id, pieceId: it.pieceId, name: it.name, flip: it.flip, rot: it.rot,
        cut: it.cut.map(([u, v]) => [u + dx, v + dy]),
        box: { x0: x, y0: top, x1: x + it.box.w, y1: top + it.box.h },
        // 印刷圖座標 → 版片座標（取樣樹皮用）
        toPiece: ([X, Y]) => {
          let u = X - dx, v = Y - dy;
          if (it.rot) [u, v] = [-v, u];
          return [it.flip ? -u : u, v];
        },
        label: [x, top + it.box.h + 0.4],
      });
    }
    y += r.h + labelGap;
  }
  return { width, length: best.length, yards: best.length / YARD, placed, header, margin };
}
