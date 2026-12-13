// 把平面版型「縫」成 3D 褲子（幾何包覆，不做布料物理模擬）。
//
// 做法：沿著高度一層一層處理。每一層的橫切面由版片在那個高度的寬度決定：
//   - 胯下以上：左右兩半各是一個橢圓，兩個橢圓在中心重疊（像花生），重疊處就是前後中心線（襠線）。
//   - 往胯下靠近時兩個橢圓的圓心慢慢分開，到股下線剛好相切，之下就是兩條獨立的褲管。
//   - 每一層橢圓的弧長都等於版片在該高度的寬度，所以布面沒有被橫向拉伸，3D 就是版片縫起來的樣子。
// 每個 3D 頂點都記住它在版片上的座標（公分），之後貼圖與輸出印刷檔都靠這個對應。
//
// 3D 座標（公分）：X 向右（穿著者的左手邊為 +X），Y 向上（褲口 Y = 0），Z 向前。

import { outline } from './pattern.js';

const PHI_STEPS = 96;

// ---- 版片橫切：某個 y 高度，版片從哪裡到哪裡 ----
function sliceAt(poly, y) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if ((p[1] - y) * (q[1] - y) > 0 || p[1] === q[1]) continue;
    const x = p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]);
    lo = Math.min(lo, x); hi = Math.max(hi, x);
  }
  return lo <= hi ? [lo, hi] : null;
}

function yRange(poly) {
  let a = Infinity, b = -Infinity;
  for (const p of poly) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); }
  return [a, b];
}

const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// 半個橢圓環從 phiStart 到 0 的弧長表（等分角度取樣）
function arcTable(cx, ax, az, phiStart) {
  const phis = [], s = [0];
  for (let i = 0; i <= PHI_STEPS; i++) phis.push(phiStart * (1 - i / PHI_STEPS));
  for (let i = 1; i <= PHI_STEPS; i++) {
    const a = phis[i - 1], b = phis[i];
    s.push(s[i - 1] + Math.hypot(ax * (Math.cos(b) - Math.cos(a)), az * (Math.sin(b) - Math.sin(a))));
  }
  return { phis, s, total: s[PHI_STEPS] };
}

function phiAtArc(tab, s) {
  const { phis, s: S } = tab;
  if (s <= 0) return phis[0];
  if (s >= S[PHI_STEPS]) return phis[PHI_STEPS];
  let lo = 0, hi = PHI_STEPS;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] < s) lo = m; else hi = m; }
  return lerp(phis[lo], phis[hi], (s - S[lo]) / (S[hi] - S[lo] || 1));
}

// ---- 主函式 ----
export function buildPants3D(draft, opts = {}) {
  const o = { gather: true, rowStep: 1, cols: 36, ...opts };
  const front = draft.pieces.find(p => p.id === 'front');
  const back = draft.pieces.find(p => p.id === 'back');
  const polyF = outline(front), polyB = outline(back);
  const L = draft.dims.length;
  const cF = front.marks.lines.crotch, cB = back.marks.lines.crotch, hipY = front.marks.lines.hip;
  const [yF0] = yRange(polyF);

  // 後片的 y 對應到前片的 y（讓兩片的股下線在 3D 中同高）
  const backToFront = yb => (yb <= cB ? yb * cF / cB : cF + (yb - cB) * (L - cF) / (L - cB));
  const frontToBack = yf => (yf <= cF ? yf * cB / cF : cB + (yf - cF) * (L - cB) / (L - cF));

  const rawF = yf => { const s = sliceAt(polyF, Math.min(L - 1e-3, Math.max(yF0 + 1e-3, yf))); return s[1] - s[0]; };
  const rawB = yf => { const s = sliceAt(polyB, Math.min(L - 1e-3, Math.max(1e-3, frontToBack(yf)))); return s[1] - s[0]; };
  // 襠彎在股下點附近幾乎水平，版片寬度在最後幾公分突然變大；那段布實際上是繞到兩腿之間的下方。
  // 所以在股下線上下 CROTCH_BLEND 公分內把寬度平滑過渡，這一帶的布用比例分配（只影響胯下內側一小塊）。
  const CROTCH_BLEND = 7;
  const smoothWidth = raw => yf => {
    const a = cF - CROTCH_BLEND, b = cF + CROTCH_BLEND;
    if (yf <= a || yf >= b) return raw(yf);
    return lerp(raw(a), raw(b), smooth((yf - a) / (b - a)));
  };
  const widthF = smoothWidth(rawF), widthB = smoothWidth(rawB);

  // 鬆緊帶收縮：腰頭收到腰圍，褲口收到腳踝
  const waistElastic = (draft.body.waist[0] + draft.body.waist[1]) / 2 + 2;
  const waistRatio = o.gather ? Math.min(1, waistElastic / draft.checks.waistTotal) : 1;
  const ankleElastic = 24 + (draft.body.hip[1] - 90) * 0.12;
  const hemRatio = o.gather ? Math.min(1, ankleElastic / draft.dims.hemCirc) : 1;
  const casing = 3.5;

  // ---- 每一層的橫切面 ----
  const cache = new Map();
  let crotchCx = null;
  function level(yf) {
    const key = Math.round(yf * 100);
    if (cache.has(key)) return cache.get(key);
    const yc = Math.max(0, yf);               // 後中心上提的部分沿用上緣那一層
    const wf = widthF(yc), wb = widthB(yc);
    // 兩個橢圓圓心距離（相對於橫向半徑）：腰臀處重疊多，往胯下逐漸分開
    const kappa = yc < cF ? lerp(0.32, 1, smooth((yc - hipY * 0.5) / (cF - hipY * 0.5))) : 1;
    let ax = (wf + wb) / (2 * Math.PI), azf = ax, azb = ax, cx = 0, phiS = Math.PI, tf, tb;
    for (let it = 0; it < 40; it++) {
      ax = (azf + azb) / 2;
      if (yc < cF) {
        cx = kappa * ax;
        phiS = cx >= ax ? Math.PI : Math.acos(-cx / ax);
      } else {
        // 股下以下是兩條完整的褲管：微微往外分開，且不互相穿透
        cx = Math.max(ax, crotchCx + (yc - cF) * 0.1);
        phiS = Math.PI;
      }
      tf = arcTable(cx, ax, azf, phiS); tb = arcTable(cx, ax, azb, phiS);
      azf *= wf / tf.total; azb *= wb / tb.total;
    }
    tf = arcTable(cx, ax, azf, phiS); tb = arcTable(cx, ax, azb, phiS);
    // 收縮倍率與中心
    let scale = 1, sc = [0, 0];
    if (yf < hipY * 0.6) scale = lerp(waistRatio, 1, smooth(yc / (hipY * 0.6)));
    if (yf > L - casing - 9) { scale = lerp(1, hemRatio, smooth((yf - (L - casing - 9)) / 9)); sc = [cx, 0]; }
    const lv = { yf, cx, ax, azf, azb, phiS, tf, tb, scale, sc, Y: L - yf };
    cache.set(key, lv);
    return lv;
  }
  crotchCx = (() => { const l = level(cF - 1e-3); return l.ax; })();
  cache.clear();

  // 把「某一層、從內側（襠或股下）量起的弧長 s」轉成 3D 點
  function point(lv, isFront, s, side) {
    const tab = isFront ? lv.tf : lv.tb;
    const phi = phiAtArc(tab, s);
    const az = isFront ? lv.azf : lv.azb;
    let x = lv.cx + lv.ax * Math.cos(phi);
    let z = (isFront ? 1 : -1) * az * Math.sin(phi);
    if (lv.scale !== 1) {
      // 收縮處加上細小皺褶（沿布面方向的波紋），讓人看出鬆緊帶抓皺
      const amp = (1 - lv.scale) * 0.7;
      const nx = Math.cos(phi) * az, nz = (isFront ? 1 : -1) * Math.sin(phi) * lv.ax;
      const nl = Math.hypot(nx, nz) || 1;
      const ripple = amp * Math.sin(s * Math.PI * 2 / 2.2);
      x = lv.sc[0] + (x - lv.sc[0]) * lv.scale + ripple * nx / nl;
      z = lv.sc[1] + (z - lv.sc[1]) * lv.scale + ripple * nz / nl;
    }
    return [side * x, lv.Y, z];
  }

  // ---- 每一片版片做成網格 ----
  function pieceMesh(piece, poly, isFront, side) {
    const [y0, y1] = yRange(poly);
    const ys = [];
    for (let y = y0 + 0.01; y < y1 - 0.01; y += o.rowStep) ys.push(y);
    ys.push(y1 - 0.01);
    const positions = [], uvs = [], indices = [];
    const cols = o.cols;
    for (const y of ys) {
      const sl = sliceAt(poly, y);
      const yf = isFront ? y : backToFront(y);
      const lv = level(yf);
      const arcTotal = (isFront ? lv.tf : lv.tb).total;
      for (let c = 0; c <= cols; c++) {
        const x = lerp(sl[0], sl[1], c / cols);
        // 一般情況弧長 = 版片寬度；股下附近用比例；後中心上提的部分（y < 0）只有一小段，從內側量起
        const s = yf < 0 ? x - sl[0] : (c / cols) * arcTotal;
        positions.push(...point(lv, isFront, s, side));
        uvs.push(x, y);          // 版片座標（公分）
      }
    }
    for (let r = 0; r < ys.length - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
        // 讓三角形朝外：右半（side=1）與左半繞向相反，前片與後片也相反
        const flip = (side > 0) !== isFront;
        if (flip) indices.push(a, b, d, b, e, d); else indices.push(a, d, b, b, d, e);
      }
    }
    return { id: `${piece.id}-${side > 0 ? 'L' : 'R'}`, pieceId: piece.id, side: side > 0 ? 'L' : 'R', positions, uvs, indices, rows: ys.length, cols };
  }

  const pieces = [];
  for (const side of [1, -1]) {
    pieces.push(pieceMesh(front, polyF, true, side));
    pieces.push(pieceMesh(back, polyB, false, side));
  }

  // ---- 腰頭：沿著褲身上緣那一圈，往上長出腰頭寬度 ----
  const wbPiece = draft.pieces.find(p => p.id === 'waistband');
  const W = draft.checks.waistTotal, wbH = draft.dims.waistbandHeight;
  const top = level(0);
  const quarterF = top.tf.total, quarterB = top.tb.total;
  const ring = 4 * 40;
  const positions = [], uvs = [], indices = [];
  const rowsY = [0, 0.25, 0.5, 0.75, 1];
  for (const t of rowsY) {
    for (let k = 0; k <= ring; k++) {
      const u = k / ring;                        // 0 = 後中心，0.5 = 前中心
      // 一圈分四段：後中心→右側（後片）→前中心（前片）→左側（前片）→後中心（後片）
      const q = u * 4, seg = Math.min(3, Math.floor(q)), f = q - seg;
      let p;
      if (seg === 0) p = point(top, false, f * quarterB, -1);
      else if (seg === 1) p = point(top, true, (1 - f) * quarterF, -1);
      else if (seg === 2) p = point(top, true, f * quarterF, 1);
      else p = point(top, false, (1 - f) * quarterB, 1);
      positions.push(p[0], p[1] + t * wbH, p[2]);
      uvs.push(u * W, 2 * wbH - t * wbH);       // 腰頭外側那一半（對折線以下）
    }
  }
  for (let r = 0; r < rowsY.length - 1; r++) for (let k = 0; k < ring; k++) {
    const a = r * (ring + 1) + k, b = a + 1, d = a + ring + 1, e = d + 1;
    indices.push(a, b, d, b, e, d);
  }
  pieces.push({ id: 'waistband', pieceId: wbPiece.id, side: '', positions, uvs, indices, rows: rowsY.length, cols: ring });

  // 給布料模擬用：版片上任一點 → 包覆形狀上的 3D 位置（模擬的初始狀態）
  function mapPoint(isFront, side, x, y) {
    const poly = isFront ? polyF : polyB;
    const [y0, y1] = yRange(poly);
    const yy = Math.min(y1 - 1e-3, Math.max(y0 + 1e-3, y));
    const sl = sliceAt(poly, yy);
    const yf = isFront ? yy : backToFront(yy);
    const lv = level(yf);
    const arcTotal = (isFront ? lv.tf : lv.tb).total;
    const w = Math.max(1e-6, sl[1] - sl[0]);
    const s = yf < 0 ? x - sl[0] : Math.min(1, Math.max(0, (x - sl[0]) / w)) * arcTotal;
    return point(lv, isFront, s, side);
  }
  // 腰頭：u = 0～1 沿一圈（0 後中心、0.5 前中心），t = 0～1 由下往上
  function mapWaistband(u, t) {
    u = ((u % 1) + 1) % 1;
    const q = u * 4, seg = Math.min(3, Math.floor(q)), f = q - seg;
    let p;
    if (seg === 0) p = point(top, false, f * quarterB, -1);
    else if (seg === 1) p = point(top, true, (1 - f) * quarterF, -1);
    else if (seg === 2) p = point(top, true, f * quarterF, 1);
    else p = point(top, false, (1 - f) * quarterB, 1);
    return [p[0], p[1] + t * wbH, p[2]];
  }

  return { pieces, height: L + wbH, waistRatio, hemRatio, crotchY: cF, mapPoint, mapWaistband, length: L };
}

// 檢查橫向是否沒有被拉伸：每一列 3D 長度對版片寬度的比值（不收縮時應接近 1）
export function rowStretch(mesh) {
  const out = [];
  const { positions: P, uvs: U, rows, cols } = mesh;
  for (let r = 0; r < rows; r++) {
    let L3 = 0;
    const i0 = r * (cols + 1);
    for (let c = 0; c < cols; c++) {
      const a = (i0 + c) * 3, b = a + 3;
      L3 += Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
    }
    const w = U[(i0 + cols) * 2] - U[i0 * 2];
    if (w > 2) out.push([U[i0 * 2 + 1], L3 / w]);
  }
  return out;
}
