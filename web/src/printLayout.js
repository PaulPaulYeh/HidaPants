// 印刷排版：把有樹皮的版片（褲身、腰頭、側袋布、扣環）排在布寬內（布紋方向 = 布的長度方向，版片只能直放或轉 180°），算出要印多長。
// 每片都是「布的正面朝上」看到的樣子：右前片與左後片在版片座標裡是左右相反的，要翻過來印。

import { seamAllowance } from './pattern.js';
import { rasterize, withLabel, nest, CELL } from './nest.js';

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

// 排料：用 nest.js 把版片的真實形狀（不是外接矩形）塞進布寬，讓印刷長度最短。
// 布紋一律跟布的長度方向平行；版片可以轉 180°（上下顛倒，布紋仍然直向），一片的寬腰臀靠著另一片的窄褲口，可以省很多布。
// 只用一般針織／昇華轉印布，沒有倒順毛問題，所以網站上一律開著（allowFlip 預設 true；絨毛布才需要關）。
// opts.waistbandVertical：腰頭可以直放（四面彈的布可以）：橫放、直放都試，挑省的
// 每片下面留一小塊印標籤文字（高 labelH 公分，寬同版片下緣、至少 labelW 公分；字太長會縮小）。同樣的輸入結果一定相同（主畫面與輸出用的 worker 各算一次）。
const cache = new Map();
export function printLayout(draft, allowance, opts = {}) {
  const key = JSON.stringify([draft.options, draft.dims, allowance, opts]);
  if (!cache.has(key)) {
    if (cache.size > 20) cache.clear();
    // 選項只是「允許」：關掉該選項的排法也算一次，取比較短的（隨機搜尋在選擇變多時不一定找得到原本那個）
    const variants = [opts];
    if (opts.waistbandVertical) variants.push({ ...opts, waistbandVertical: false });
    if (opts.allowFlip !== false) variants.push({ ...opts, waistbandVertical: false, allowFlip: false });
    let best = null;
    for (const o of variants) {
      const r = computeLayout(draft, allowance, o);
      if (!r.error && (!best || r.length < best.length - 1e-6)) best = r;
    }
    cache.set(key, best ?? computeLayout(draft, allowance, opts));
  }
  return cache.get(key);
}

function computeLayout(draft, allowance, { width = 152, margin = 1.5, gap = 1, labelW = 8, labelH = 1.1, header = 4, waistbandVertical = false, allowFlip = true, tries = 300 } = {}) {
  const usable = width - 2 * margin;
  const items = PRINT_PIECES.map(p => {
    const piece = draft.pieces.find(q => q.id === p.pieceId);
    const cut0 = seamAllowance(piece, allowance);
    // 版片座標 → 擺放前的「布面」座標（翻面、直放、上下顛倒）
    const faceOf = (rot, r180) => ([x, y]) => {
      let u = p.flip ? -x : x, v = y;
      if (rot) [u, v] = [v, -u];
      if (r180) [u, v] = [-u, -v];
      return [u, v];
    };
    const variants = [];
    for (const rot of p.id === 'waistband' && waistbandVertical ? [false, true] : [false]) {
      for (const r180 of allowFlip ? [false, true] : [false]) {
        const cut = cut0.map(faceOf(rot, r180));
        if (bbox(cut).w > usable) continue;
        variants.push({ rot, r180, cut, shape: withLabel(rasterize(cut, gap / 2), labelW, labelH) });
      }
    }
    return { ...p, variants, box: bbox(cut0) };
  });
  for (const it of items) if (!it.variants.length) return { error: `${it.name} 寬 ${it.box.w.toFixed(1)} cm，超過布寬` };

  const res = nest(items.map(it => ({ key: it.id, options: it.variants.map(v => v.shape) })), usable, { tries });

  // 每片的位置：布面座標 → 整張印刷圖的座標（公分，左上角為原點）
  const placed = res.placed.map(pl => {
    const it = items.find(i => i.id === pl.key), v = it.variants[pl.opt], sh = v.shape;
    const dx = margin + CELL * (pl.col - sh.x0), dy = header + CELL * (pl.row - sh.y0);
    const cut = v.cut.map(([u, w]) => [u + dx, w + dy]);
    const b = bbox(cut);
    return {
      id: it.id, pieceId: it.pieceId, name: it.name, flip: it.flip, rot: v.rot, r180: v.r180,
      cut, box: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 },
      // 印刷圖座標 → 版片座標（取樣樹皮用）
      toPiece: ([X, Y]) => {
        let u = X - dx, w = Y - dy;
        if (v.r180) [u, w] = [-u, -w];
        if (v.rot) [u, w] = [-w, u];
        return [it.flip ? -u : u, w];
      },
      label: [margin + CELL * (pl.col + sh.label.col), header + CELL * (pl.row + sh.label.row) + 0.15],
      labelW: sh.label.w,
    };
  });
  const length = header + res.length + margin;
  return { width, length, yards: length / YARD, placed, header, margin };
}
