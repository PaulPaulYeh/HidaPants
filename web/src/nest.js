// 排料（nesting）：把不規則的版片塞進固定布寬裡，讓布用得越短越好。
// 用格子近似版片形狀（每格 CELL 公分）：每片在每一列只記「從哪格到哪格」的範圍，
// 擺放時從布的上緣往下、由左往右找第一個放得下的位置（左上優先）。
// 版片可以有幾種擺法（例如正放、轉 180°），每片都挑「放下後布用得最短」的那一種。
// 不同的擺放順序結果不同：試很多種順序（固定亂數種子，結果每次都一樣），留最短的。

export const CELL = 0.5;

// 多邊形 → 每一列的 [左, 右] 格子範圍（含 pad 公分的間距）。回傳 { rows: [[l, r] | null], x0, y0, w, h }（格子單位）
export function rasterize(poly, pad = 0, cell = CELL) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const gx0 = Math.floor((x0 - pad) / cell), gy0 = Math.floor((y0 - pad) / cell);
  const h = Math.ceil((y1 + pad) / cell) - gy0, w = Math.ceil((x1 + pad) / cell) - gx0;
  // 版片本身每一列（y 在 [r, r+1) 格）占的 x 範圍：取這一列上下緣與中間的掃描線，加上落在這一列裡的頂點
  const raw = [];
  const n = poly.length;
  for (let r = 0; r < h; r++) {
    const ya = (gy0 + r) * cell, yb = ya + cell;
    let lo = Infinity, hi = -Infinity;
    for (const y of [ya, (ya + yb) / 2, yb]) {
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [ax, ay] = poly[j], [bx, by] = poly[i];
        if ((ay > y) !== (by > y)) { const x = ax + ((y - ay) * (bx - ax)) / (by - ay); lo = Math.min(lo, x); hi = Math.max(hi, x); }
      }
    }
    for (const [x, y] of poly) if (y >= ya && y <= yb) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    raw.push(lo <= hi ? [lo, hi] : null);
  }
  // 間距：上下 pad 範圍內的列合併，左右各加 pad
  const k = Math.ceil(pad / cell), rows = [];
  for (let r = 0; r < h; r++) {
    let lo = Infinity, hi = -Infinity;
    for (let d = -k; d <= k; d++) { const s = raw[r + d]; if (s) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]); } }
    rows.push(lo <= hi ? [Math.floor((lo - pad) / cell) - gx0, Math.ceil((hi + pad) / cell) - gx0 - 1] : null);
  }
  return { rows, x0: gx0, y0: gy0, w, h };
}

// 在形狀的最下面加一塊放標籤文字的空間：高 lh 公分，寬度跟最下面那一列一樣（至少 minW 公分），靠左對齊
export function withLabel(shape, minW, lh, cell = CELL) {
  const rows = shape.rows.slice();
  let last = rows.length - 1;
  while (last >= 0 && !rows[last]) last--;
  const [l, r] = rows[last], add = Math.ceil(lh / cell), wc = Math.max(r - l + 1, Math.ceil(minW / cell));
  for (let i = 0; i < add; i++) rows.push([l, l + wc - 1]);
  return { ...shape, rows, h: rows.length, label: { col: l, row: last + 1, w: wc * cell } };
}

// 簡單的固定種子亂數
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// items：[{ key, options: [shape, ...] }]（每種擺法一個 shape）；width：布寬（公分）
// 回傳 { length（公分）, placed: [{ key, opt, col, row }] }（col/row：shape 原點擺在第幾格）
// 搜尋：大片（面積 ≥ 最大那片的 1/5）的順序與擺法隨機抽樣，小片照大小排在後面、擺法自動挑
export function nest(items, width, { cell = CELL, tries = 300, seed = 1 } = {}) {
  const W = Math.floor(width / cell);
  const area = s => s.rows.reduce((a, r) => a + (r ? r[1] - r[0] + 1 : 0), 0);
  const A = new Map(items.map(it => [it, Math.min(...it.options.map(area))]));
  const maxA = Math.max(...A.values());
  const big = items.filter(it => A.get(it) >= maxA / 5).sort((p, q) => A.get(q) - A.get(p));
  const small = items.filter(it => A.get(it) < maxA / 5).sort((p, q) => A.get(q) - A.get(p));
  const runs = [{ order: [...big, ...small], force: new Map() }];          // 1. 照大小、擺法自動挑
  const rand = rng(seed);
  for (let t = 0; t < tries; t++) {
    const a = big.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const force = new Map();
    for (const it of a) if (it.options.length > 1 && rand() < 0.85) force.set(it, Math.floor(rand() * it.options.length));
    runs.push({ order: [...a, ...small], force });
  }
  let best = null;
  for (const r0 of runs) {
    const r = place(r0.order, r0.force, W, best ? best.rowsUsed : Infinity);
    if (r && (!best || r.rowsUsed < best.rowsUsed)) best = r;
  }
  return { length: best.rowsUsed * cell, placed: best.placed };
}

function place(order, force, W, limit) {
  const occ = [];           // 每一列：Uint8Array(W)，1 = 已占用
  const pre = [];           // 每一列的累加和（查一段有沒有被占用）
  const ensure = n => { while (occ.length < n) { occ.push(new Uint8Array(W)); pre.push(new Int32Array(W + 1)); } };
  // 放得下回傳 0；放不下回傳可以往右跳幾格（跳過擋住的那一格）
  const blocked = (s, col, row) => {
    for (let i = 0; i < s.h; i++) {
      const sp = s.rows[i];
      if (!sp) continue;
      const y = row + i;
      if (y >= occ.length) break;
      const l = sp[0] + col, r = sp[1] + col, P = pre[y];
      if (P[r + 1] - P[l] === 0) continue;
      const o = occ[y];
      let c = r;
      while (!o[c]) c--;
      return c - l + 1;
    }
    return 0;
  };
  let used = 0;
  const placed = [];
  for (const it of order) {
    let pick = null;
    const ks = force.has(it) ? [force.get(it)] : it.options.map((_, k) => k);
    for (const k of ks) {
      const s = it.options[k];
      let minL = Infinity, maxR = -Infinity;
      for (const sp of s.rows) if (sp) { minL = Math.min(minL, sp[0]); maxR = Math.max(maxR, sp[1]); }
      if (maxR - minL + 1 > W) continue;
      const cLo = -minL, cHi = W - 1 - maxR;
      for (let row = 0; ; row++) {
        if (pick && row + s.h > pick.bottom) break;      // 不可能比已選的更好
        let found = -1;
        for (let col = cLo; col <= cHi;) {
          const j = blocked(s, col, row);
          if (!j) { found = col; break; }
          col += j;
        }
        if (found >= 0) {
          const bottom = Math.max(used, row + s.h), left = found + minL;
          if (!pick || bottom < pick.bottom || (bottom === pick.bottom && (row < pick.row || (row === pick.row && left < pick.left)))) pick = { k, col: found, row, bottom, left };
          break;
        }
      }
    }
    if (!pick || pick.bottom >= limit) return null;
    const s = it.options[pick.k];
    ensure(pick.row + s.h);
    for (let i = 0; i < s.h; i++) {
      const sp = s.rows[i];
      if (!sp) continue;
      const o = occ[pick.row + i], p = pre[pick.row + i];
      for (let c = sp[0] + pick.col; c <= sp[1] + pick.col; c++) o[c] = 1;
      for (let c = 0; c < W; c++) p[c + 1] = p[c] + o[c];
    }
    used = Math.max(used, pick.row + s.h);
    placed.push({ key: it.key, opt: pick.k, col: pick.col, row: pick.row });
  }
  return { rowsUsed: used, placed };
}
