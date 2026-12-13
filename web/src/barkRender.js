// 把樹皮「印」到每一片版片上：版片的每個像素 → 3D 褲子 → 樹 → 樹皮貼圖的顏色。
// 左右兩片花紋不同（各自對到不同的枝幹），所以每一片（左前、右前、左後、右後、腰頭、四片側袋布、兩條扣環）各輸出一張圖。
// 這張圖同時是 3D 預覽的貼圖，也是之後輸出印刷檔的來源。

import { outline } from './pattern.js';
import { buildPants3D } from './pants3d.js';
import { makeBarkMapper, hitTree, pantsSkeleton } from './barkMap.js';

export const BARK_INSTANCES = [
  { id: 'front-L', pieceId: 'front', isFront: true, side: 1 },
  { id: 'front-R', pieceId: 'front', isFront: true, side: -1 },
  { id: 'back-L', pieceId: 'back', isFront: false, side: 1 },
  { id: 'back-R', pieceId: 'back', isFront: false, side: -1 },
  { id: 'waistband', pieceId: 'waistband' },
  // 側袋布：每個口袋兩片，一片接在前片側縫、一片接在後片側縫，各自印「它躲在後面的那塊」褲身的花紋
  { id: 'sideBag-FL', pieceId: 'sideBag', host: 'front', isFront: true, side: 1 },
  { id: 'sideBag-BL', pieceId: 'sideBag', host: 'back', isFront: false, side: 1 },
  { id: 'sideBag-FR', pieceId: 'sideBag', host: 'front', isFront: true, side: -1 },
  { id: 'sideBag-BR', pieceId: 'sideBag', host: 'back', isFront: false, side: -1 },
  // 扣環：夾在後片側縫袋口中間，印後片袋口旁邊那一小塊
  { id: 'loop-L', pieceId: 'loop', host: 'back', isFront: false, side: 1 },
  { id: 'loop-R', pieceId: 'loop', host: 'back', isFront: false, side: -1 },
];

// 外側縫在高度 y 的 x 座標（前後片的外側縫都在 x 正方向）
function sideX(piece, y) {
  const pts = piece.edges.find(e => e.name === 'side').pts;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) return a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
  }
  return pts[0][0];
}

// 小配件的版片座標 → 它所在位置的褲身版片座標
function hostPoint(draft, it, x, y) {
  const host = draft.pieces.find(p => p.id === it.host);
  if (it.pieceId === 'sideBag') {
    // 袋布 x = 0 是接外側縫的那一邊、往褲子裡面延伸；y = 0 在袋口上方 2 cm
    const Y = draft.pockets.sideTop - 2 + y;
    return [sideX(host, Y) - x, Y];
  }
  // 扣環布條（寬 3 × 長 7）：長邊沿水平方向擺在袋口中間、一端在側縫
  const mid = (draft.pockets.sideTop + draft.pockets.sideBottom) / 2;
  const Y = mid - 1.5 + x;
  return [sideX(host, Y) - 7 + y, Y];
}

// sample(u, v) → [r, g, b]：讀樹皮貼圖（u, v 是掃描檔的貼圖座標 0～1）
// ppc：每公分幾個像素；margin：版片外多印的寬度（公分，要涵蓋縫份）
// 這個像素到樹表面的距離上限（打到的點與 q 的距離），給下一個像素縮小搜尋範圍
function closestBound(tree, q, hit) {
  const P = tree.surface.pos, o = hit.t * 9, w = hit.w;
  const x = P[o] * w[0] + P[o + 3] * w[1] + P[o + 6] * w[2];
  const y = P[o + 1] * w[0] + P[o + 4] * w[1] + P[o + 7] * w[2];
  const z = P[o + 2] * w[0] + P[o + 5] * w[1] + P[o + 8] * w[2];
  return Math.hypot(x - q[0], y - q[1], z - q[2]);
}

// 版片上一點 → 樹皮貼圖座標。回傳 fn(instId, x, y, prev) → { uv, prev }（prev 給下一個相鄰像素加速）
export function makePieceUV(draft, tree, placement = {}) {
  // 用沒有收縮的包覆形狀：水平方向本來就按半徑比例對應，收縮與否結果一樣，但少了皺褶波紋的干擾
  const pants = buildPants3D(draft, { gather: false });
  const map = makeBarkMapper(tree, pants, draft, placement);
  const W = draft.checks.waistTotal, wb = draft.dims.waistbandHeight;
  const inst = Object.fromEntries(BARK_INSTANCES.map(i => [i.id, i]));
  return function (id, x, y, prev = null) {
    const it = inst[id];
    let p, side;
    if (it.pieceId === 'waistband') {
      // 腰頭對折：外側那一半（y = wb～2wb）由接縫往上；內側那一半當作同一圈樹皮的鏡像延伸
      const t = y >= wb ? (2 * wb - y) / wb : y / wb;
      p = pants.mapWaistband(x / W, Math.min(1, Math.max(0, t)));
      side = p[0] >= 0 ? 1 : -1;
    } else if (it.host) {
      const [hx, hy] = hostPoint(draft, it, x, y);
      p = pants.mapPoint(it.isFront, it.side, hx, hy);
      side = it.side;
    } else {
      p = pants.mapPoint(it.isFront, it.side, x, y);
      side = it.side;
    }
    const q = map(p[0], p[1], p[2], side);
    const hit = hitTree(tree, q, prev);
    return { uv: tree.surface.uvAt(hit), prev: { q, d: closestBound(tree, q, hit) } };
  };
}

export function renderBark(draft, tree, sample, { ppc = 4, margin = 4, placement = {}, onProgress } = {}) {
  const uvAt = makePieceUV(draft, tree, placement);
  const out = [];
  let done = 0;
  const total = BARK_INSTANCES.length;
  for (const inst of BARK_INSTANCES) {
    const piece = draft.pieces.find(p => p.id === inst.pieceId);
    const poly = outline(piece);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 -= margin; y0 -= margin; x1 += margin; y1 += margin;
    const width = Math.ceil((x1 - x0) * ppc), height = Math.ceil((y1 - y0) * ppc);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let j = 0; j < height; j++) {
      const y = y0 + (j + 0.5) / ppc;
      let prev = null;
      for (let i = 0; i < width; i++) {
        const r = uvAt(inst.id, x0 + (i + 0.5) / ppc, y, prev);
        prev = r.prev;
        const c = sample(r.uv[0], r.uv[1]);
        const k = (j * width + i) * 4;
        data[k] = c[0]; data[k + 1] = c[1]; data[k + 2] = c[2]; data[k + 3] = 255;
      }
    }
    out.push({ id: inst.id, pieceId: inst.pieceId, x0, y0, w: x1 - x0, h: y1 - y0, width, height, ppc, data });
    onProgress?.(++done / total);
  }
  return out;
}

// 樹皮被放大了多少倍：高度方向（褲長 ÷ 樹長）與水平方向（褲子周長 ÷ 樹周長），以及印出來的解析度
export function barkScales(draft, tree, placement = {}) {
  const pants = buildPants3D(draft, { gather: false });
  const wb = draft.dims.waistbandHeight, top = pants.length + wb, crotch = pants.length - pants.crotchY;
  const P = pantsSkeleton(pants, top), T = tree.skeleton;
  const sc = 1 / (placement.zoom ?? 1);
  const avg = (y0, y1, kind, ty) => {
    let s = 0, n = 0;
    for (let y = y0; y <= y1; y += 1) { s += P.at(kind, y)[2] / T.at(kind, ty(y))[2]; n++; }
    return s / n;
  };
  const trunkV = (top - crotch) / (tree.trunkTop * sc);
  const out = {
    trunk: { v: trunkV, h: avg(crotch + 4, top - 2, 'all', y => ((y - crotch) / (top - crotch)) * tree.trunkTop) },
  };
  for (const k of ['L', 'R']) {
    const end = tree.legEnd[k];
    out[k] = { v: crotch / (-end * sc), h: avg(4, crotch - 6, k, y => ((crotch - y) / crotch) * end) };
  }
  const px = tree.meta.pxPerCm ?? 28;
  for (const r of Object.values(out)) { r.pxPerCm = px / Math.max(r.v, r.h); r.dpi = r.pxPerCm * 2.54; }
  return out;
}
