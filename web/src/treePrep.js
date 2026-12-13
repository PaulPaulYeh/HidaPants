// 把 Y 字樹枝的掃描整理成網頁用的資料（tools/prepare_tree.py 的網頁版，上傳新的樹時在瀏覽器裡跑）。
//
// 輸入：三角形頂點（任意單位、任意擺放方向）與貼圖座標（v 向上，OBJ 的慣例）。
// 輸出：與 prepare_tree.py 相同格式的 tree.json（meta）與 tree.bin。
//
// 跟 Python 版的差別：
//   - 自動判斷方向：試 ±X、±Y、±Z 與主軸，找「一根樹幹 → 分岔 → 兩根枝幹」最明顯的方向（樹躺著、倒著掃都可以）。
//   - 自動判斷單位（公尺／公分／公釐），也可以手動指定。
//   - 切片用「三角形與平面的交線」而不是頂點，網格疏密不同的掃描都能用。
//   - 樹幹那端：有地面就把地面附近切掉，沒有地面（鋸下來的樹枝）就只去掉切口。

import { t } from './i18n.js';

const CELL = 0.6;      // 切片連通判斷的格子（公分）

// ---- 小工具 ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

// 三角形湯 → 共用頂點（掃描檔的頂點常常每個三角形各存一份）
function dedupe(pos) {
  const n = pos.length / 3, map = new Map(), V = [], F = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${pos[3 * i]},${pos[3 * i + 1]},${pos[3 * i + 2]}`;
    let id = map.get(k);
    if (id === undefined) { id = V.length / 3; map.set(k, id); V.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); }
    F[i] = id;
  }
  return { V: Float64Array.from(V), F };
}

// 一組「高度 H、平面座標 A/B」的切片器：sectionAt(y) 回傳交線線段 [a1, b1, a2, b2, ...]
function slicer(H, A, B, F, tris = null) {
  const list = tris ?? Uint32Array.from({ length: F.length / 3 }, (_, i) => i);
  const lo = new Float64Array(list.length), hi = new Float64Array(list.length);
  list.forEach((t, k) => {
    const h0 = H[F[3 * t]], h1 = H[F[3 * t + 1]], h2 = H[F[3 * t + 2]];
    lo[k] = Math.min(h0, h1, h2); hi[k] = Math.max(h0, h1, h2);
  });
  const order = Uint32Array.from({ length: list.length }, (_, i) => i).sort((a, b) => lo[a] - lo[b]);
  const loSorted = Float64Array.from(order, k => lo[k]);
  let hMin = Infinity, hMax = -Infinity;
  for (let k = 0; k < list.length; k++) { if (lo[k] < hMin) hMin = lo[k]; if (hi[k] > hMax) hMax = hi[k]; }
  function sectionAt(y) {
    const segs = [];
    // 二分搜尋：lo <= y 的三角形
    let a = 0, b = order.length;
    while (a < b) { const m = (a + b) >> 1; if (loSorted[m] <= y) a = m + 1; else b = m; }
    for (let s = 0; s < a; s++) {
      const k = order[s];
      if (hi[k] < y) continue;
      const t = list[k], i0 = F[3 * t], i1 = F[3 * t + 1], i2 = F[3 * t + 2];
      const pts = [];
      for (const [p, q] of [[i0, i1], [i1, i2], [i2, i0]]) {
        const hp = H[p] - y, hq = H[q] - y;
        if ((hp >= 0) === (hq >= 0)) continue;
        const f = hp / (hp - hq);
        pts.push(A[p] + (A[q] - A[p]) * f, B[p] + (B[q] - B[p]) * f);
      }
      if (pts.length === 4) segs.push(pts[0], pts[1], pts[2], pts[3]);
    }
    return segs;
  }
  return { sectionAt, hMin, hMax };
}

// 切片的連通區塊：線段畫到格子上、膨脹兩格補小縫，再找連通塊。
// 回傳每塊的 { len（交線總長）, cx, cz（中心）, r（平均半徑）}，太小（< 3 cm）的當雜點丟掉，由大到小排。
export function sectionComponents(segs, cell = CELL) {
  const n = segs.length / 4;
  if (!n) return [];
  let minA = Infinity, minB = Infinity, maxA = -Infinity, maxB = -Infinity;
  for (let i = 0; i < segs.length; i += 2) {
    if (segs[i] < minA) minA = segs[i]; if (segs[i] > maxA) maxA = segs[i];
    if (segs[i + 1] < minB) minB = segs[i + 1]; if (segs[i + 1] > maxB) maxB = segs[i + 1];
  }
  const W = Math.ceil((maxA - minA) / cell) + 9, Hh = Math.ceil((maxB - minB) / cell) + 9;
  let occ = new Uint8Array(W * Hh);
  const cellOf = (a, b) => (Math.floor((b - minB) / cell) + 4) * W + Math.floor((a - minA) / cell) + 4;
  for (let s = 0; s < n; s++) {
    const a1 = segs[4 * s], b1 = segs[4 * s + 1], a2 = segs[4 * s + 2], b2 = segs[4 * s + 3];
    const steps = Math.ceil(Math.hypot(a2 - a1, b2 - b1) / (cell * 0.5)) + 1;
    for (let k = 0; k <= steps; k++) occ[cellOf(a1 + (a2 - a1) * k / steps, b1 + (b2 - b1) * k / steps)] = 1;
  }
  for (let it = 0; it < 2; it++) {
    const o = occ.slice();
    for (let j = 1; j < Hh - 1; j++) for (let i = 1; i < W - 1; i++) {
      const c = j * W + i;
      if (!occ[c] && (occ[c - 1] || occ[c + 1] || occ[c - W] || occ[c + W])) o[c] = 1;
    }
    occ = o;
  }
  const lab = new Int32Array(W * Hh).fill(-1), stack = new Int32Array(W * Hh);
  let nl = 0;
  for (let c0 = 0; c0 < occ.length; c0++) {
    if (!occ[c0] || lab[c0] >= 0) continue;
    let sp = 0; stack[sp++] = c0; lab[c0] = nl;
    while (sp) {
      const c = stack[--sp];
      for (const d of [1, -1, W, -W]) { const q = c + d; if (occ[q] && lab[q] < 0) { lab[q] = nl; stack[sp++] = q; } }
    }
    nl++;
  }
  const len = new Float64Array(nl), sx = new Float64Array(nl), sz = new Float64Array(nl), segLab = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    const a1 = segs[4 * s], b1 = segs[4 * s + 1], a2 = segs[4 * s + 2], b2 = segs[4 * s + 3];
    const l = Math.hypot(a2 - a1, b2 - b1), k = lab[cellOf((a1 + a2) / 2, (b1 + b2) / 2)];
    segLab[s] = k;
    len[k] += l; sx[k] += l * (a1 + a2) / 2; sz[k] += l * (b1 + b2) / 2;
  }
  const sr = new Float64Array(nl);
  for (let s = 0; s < n; s++) {
    const k = segLab[s], cx = sx[k] / len[k], cz = sz[k] / len[k];
    const a1 = segs[4 * s], b1 = segs[4 * s + 1], a2 = segs[4 * s + 2], b2 = segs[4 * s + 3];
    sr[k] += Math.hypot(a2 - a1, b2 - b1) * Math.hypot((a1 + a2) / 2 - cx, (b1 + b2) / 2 - cz);
  }
  const out = [];
  for (let k = 0; k < nl; k++) if (len[k] >= 3) out.push({ len: len[k], cx: sx[k] / len[k], cz: sz[k] / len[k], r: sr[k] / len[k] });
  return out.sort((p, q) => q.len - p.len);
}

// 整個切片（不分塊）的中心與平均半徑；pick(a, b) 只取部分線段（例如只取左半邊）
function ringOf(segs, pick = null) {
  let L = 0, sx = 0, sz = 0;
  const keep = [];
  for (let i = 0; i < segs.length; i += 4) {
    const ma = (segs[i] + segs[i + 2]) / 2, mb = (segs[i + 1] + segs[i + 3]) / 2;
    if (pick && !pick(ma, mb)) continue;
    const l = Math.hypot(segs[i + 2] - segs[i], segs[i + 3] - segs[i + 1]);
    L += l; sx += l * ma; sz += l * mb; keep.push(l, ma, mb);
  }
  if (L < 4) return null;
  const cx = sx / L, cz = sz / L;
  let r = 0;
  for (let i = 0; i < keep.length; i += 3) r += keep[i] * Math.hypot(keep[i + 1] - cx, keep[i + 2] - cz);
  return [+cx.toFixed(3), +cz.toFixed(3), +(r / L).toFixed(3)];
}

// 比最大塊小很多的（翹起來的樹皮、掛著的纖維）不算一塊
const major = c => c.filter(k => k.len >= 0.15 * c[0].len);
const isTwo = c => { const m = major(c); return m.length === 2 && m[1].len > 0.25 * m[0].len; };

// 沿著方向 a（樹幹 → 枝幹）切片，找最像分岔的位置。
// 回傳 { score, fork（高度）, trunkLen, branchLen }；score = 分岔以下「一塊」的長度 + 以上「兩塊」的長度（最多 30）
function scanAxis(V, F, C, a, step) {
  const u = norm(Math.abs(a[1]) < 0.9 ? cross(a, [0, 1, 0]) : cross(a, [1, 0, 0])), w = cross(a, u);
  const n = V.length / 3, H = new Float64Array(n), A = new Float64Array(n), B = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = [V[3 * i] - C[0], V[3 * i + 1] - C[1], V[3 * i + 2] - C[2]];
    H[i] = dot(p, a); A[i] = dot(p, u); B[i] = dot(p, w);
  }
  const sl = slicer(H, A, B, F);
  const ys = [], kinds = [];
  for (let y = sl.hMin + 1; y < sl.hMax - 1; y += step) {
    const c = sectionComponents(sl.sectionAt(y));
    ys.push(y); kinds.push(major(c).length === 1 ? 1 : isTwo(c) ? 2 : 0);
  }
  const need = Math.ceil(2 / step);          // 連續 2 cm 都是兩塊才算分岔
  let best = { score: 0 };
  for (let i = 1; i + need <= ys.length; i++) {
    if (kinds[i] !== 2 || kinds[i - 1] === 2) continue;
    let k = i; while (k < ys.length && kinds[k] === 2) k++;
    if (k - i < need) continue;
    let j = i - 1; while (j >= 0 && kinds[j] === 1) j--;
    const trunkLen = (i - 1 - j) * step, branchLen = (k - i) * step;
    const score = trunkLen >= 5 ? trunkLen + Math.min(branchLen, 30) : 0;
    if (score > best.score) best = { score, fork: ys[i], trunkLen, branchLen };
  }
  return { ...best, H, A, B, u, w, sl };
}

// 主軸（點雲最長的方向）
function principalAxis(V, C) {
  const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], n = V.length / 3;
  for (let i = 0; i < n; i++) {
    const p = [V[3 * i] - C[0], V[3 * i + 1] - C[1], V[3 * i + 2] - C[2]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[3 * r + c] += p[r] * p[c];
  }
  let v = [0.3, 0.9, 0.2];
  for (let it = 0; it < 60; it++) v = norm([dot(M.slice(0, 3), v), dot(M.slice(3, 6), v), dot(M.slice(6, 9), v)]);
  return v;
}

export const AXES = {
  '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1], '+x': [1, 0, 0], '-x': [-1, 0, 0],
};
const UNIT_SCALE = { m: 100, cm: 1, mm: 0.1 };

// 單位：看整體大小猜（樹枝大概 30 cm～3 m）
export function guessUnit(diag) {
  if (diag < 6) return 'm';
  if (diag <= 600) return 'cm';
  return 'mm';
}

/**
 * pos: Float32Array（三角形湯，每個三角形 9 個數字）；uv: Float32Array（每個三角形 6 個數字，v 向上）
 * opts: { unit: 'auto'|'m'|'cm'|'mm', axis: 'auto'|'+y'|..., texW, texH, source, name, onProgress }
 * 回傳 { meta, bin（ArrayBuffer）, report }
 */
export function prepareTree(pos, uv, opts = {}) {
  const { texW = 4096, texH = 4096, onProgress = () => {} } = opts;
  const report = { warnings: [] };
  const { V, F } = dedupe(pos);
  const nV = V.length / 3, nT = F.length / 3;
  if (nT < 500) throw new Error(t('三角形太少（{n} 個），不像是樹的掃描', { n: nT }));

  // ---- 單位 → 公分 ----
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nV; i++) for (let c = 0; c < 3; c++) { const v = V[3 * i + c]; if (v < mn[c]) mn[c] = v; if (v > mx[c]) mx[c] = v; }
  const diag = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const unit = opts.unit && opts.unit !== 'auto' ? opts.unit : guessUnit(diag);
  const s = UNIT_SCALE[unit];
  for (let i = 0; i < V.length; i++) V[i] *= s;
  report.unit = unit;
  report.size = [(mx[0] - mn[0]) * s, (mx[1] - mn[1]) * s, (mx[2] - mn[2]) * s];
  if (diag * s < 20 || diag * s > 400) report.warnings.push(t('整體大小 {cm} cm，看起來不太對，單位可能要手動指定', { cm: Math.round(diag * s) }));
  const C = [(mn[0] + mx[0]) / 2 * s, (mn[1] + mx[1]) / 2 * s, (mn[2] + mx[2]) / 2 * s];
  onProgress(0.1);

  // ---- 方向：樹幹 → 枝幹 ----
  let axes;
  if (opts.axis && opts.axis !== 'auto') axes = [[opts.axis, AXES[opts.axis]]];
  else {
    const p = principalAxis(V, C);
    axes = [...Object.entries(AXES), ['+主軸', p], ['-主軸', p.map(v => -v)]];
  }
  let best = null;
  axes.forEach(([name, a], k) => {
    const r = scanAxis(V, F, C, a, 1);
    if (!best || r.score > best.score) best = { ...r, name, a };
    onProgress(0.1 + 0.5 * (k + 1) / axes.length);
  });
  if (!best || !best.score) throw new Error(t('找不到分岔：要是一根樹幹分成兩根枝幹的 Y 字形。可以試著在「進階」手動指定方向或單位。'));
  // 用 0.5 cm 再找一次，位置比較準
  const fine = scanAxis(V, F, C, best.a, 0.5);
  const S = fine.score ? fine : best;
  const a = best.a;
  report.axis = best.name;
  report.trunkRun = S.trunkLen; report.branchRun = S.branchLen;
  onProgress(0.7);

  // 分岔中心：分岔下方 2 cm 的切片中心（3D）
  const toWorld = (h, ca, cb) => [0, 1, 2].map(c => C[c] + a[c] * h + S.u[c] * ca + S.w[c] * cb);
  const below = ringOf(S.sl.sectionAt(S.fork - 2));
  if (!below) throw new Error(t('分岔附近的切片是空的，掃描可能有破洞'));
  const forkC = toWorld(S.fork - 2, below[0], below[1]);

  // 兩根枝幹：分岔上方 10 cm（枝幹短就近一點）的兩塊
  let comps = null;
  for (const off of [10, 8, 12, 6, 14, 4, 16, 3]) {
    if (off > S.branchLen + 6) continue;
    const c = sectionComponents(S.sl.sectionAt(S.fork + off));
    if (isTwo(c)) { comps = major(c); break; }
  }
  if (!comps) throw new Error(t('分岔上方分不出兩根枝幹'));
  const [big, small] = comps[0].r >= comps[1].r ? comps : [comps[1], comps[0]];
  // 細枝 → 粗枝（垂直於樹幹的平面上）= 褲子 +X
  const ex = norm([0, 1, 2].map(c => S.u[c] * (big.cx - small.cx) + S.w[c] * (big.cz - small.cz)));
  const ez = norm(cross(ex, a));
  report.branchRadius = { thick: big.r, thin: small.r };

  // ---- 換到褲子座標：X = 粗枝那邊，Y = −樹幹方向（樹倒過來），Z = −ez ----
  const Vp = new Float64Array(V.length);
  for (let i = 0; i < nV; i++) {
    const d = [V[3 * i] - forkC[0], V[3 * i + 1] - forkC[1], V[3 * i + 2] - forkC[2]];
    Vp[3 * i] = dot(d, ex); Vp[3 * i + 1] = -dot(d, a); Vp[3 * i + 2] = -dot(d, ez);
  }
  const X = i => Vp[3 * i], Y = i => Vp[3 * i + 1], Z = i => Vp[3 * i + 2];
  const PY = new Float64Array(nV), PX = new Float64Array(nV), PZ = new Float64Array(nV);
  for (let i = 0; i < nV; i++) { PX[i] = X(i); PY[i] = Y(i); PZ[i] = Z(i); }

  // ---- 樹幹那端（褲子 +Y）：有地面的話切片會突然變很寬，從那裡往下 3 cm 切掉；沒有就只去掉 1.5 cm 的切口 ----
  const all = slicer(PY, PX, PZ, F);
  const yTop = all.hMax;
  const rs = [];
  for (let y = 1; y < yTop; y += 1) rs.push([y, ringOf(all.sectionAt(y))]);
  const ref = median(rs.filter(([y, r]) => r && y >= 3 && y <= Math.max(6, Math.min(15, yTop * 0.5))).map(([, r]) => r[2]));
  let trunkTop = yTop - 1.5, ground = false;
  for (const [y, r] of rs) {
    if (y < 5) continue;
    if (!r || r[2] > 1.6 * ref) { ground = !!r; trunkTop = Math.min(trunkTop, y - (ground ? 8 : 3)); break; }
  }
  report.ground = ground;

  // 每個三角形：中心與法線
  const keep = new Uint8Array(nT);
  const cY = new Float64Array(nT), cX = new Float64Array(nT), NN = new Float64Array(nT * 3);
  for (let t = 0; t < nT; t++) {
    const i0 = F[3 * t], i1 = F[3 * t + 1], i2 = F[3 * t + 2];
    cX[t] = (X(i0) + X(i1) + X(i2)) / 3; cY[t] = (Y(i0) + Y(i1) + Y(i2)) / 3;
    NN.set(norm(cross([X(i1) - X(i0), Y(i1) - Y(i0), Z(i1) - Z(i0)], [X(i2) - X(i0), Y(i2) - Y(i0), Z(i2) - Z(i0)])), 3 * t);
    keep[t] = cY[t] < trunkTop ? 1 : 0;
  }
  const keptList = () => { const k = []; for (let t = 0; t < nT; t++) if (keep[t]) k.push(t); return k; };
  const sliceKept = () => slicer(PY, PX, PZ, F, Uint32Array.from(keptList()));
  const lowest = sgn => { let lo = Infinity; for (let t = 0; t < nT; t++) if (keep[t] && cX[t] * sgn > 0 && cY[t] < -5 && cY[t] < lo) lo = cY[t]; return lo; };

  // 枝幹末端的鋸口：法線和枝幹方向平行的面（斜著鋸的也抓得到）
  const ks0 = sliceKept();
  let capFaces = 0;
  for (const sgn of [1, -1]) {
    const lo = lowest(sgn);
    if (!Number.isFinite(lo)) continue;
    const pick = ma => ma * sgn > 0;
    const r1 = ringOf(ks0.sectionAt(lo + 6), pick), r2 = ringOf(ks0.sectionAt(lo + 18), pick);
    const ax = r1 && r2 ? norm([r2[0] - r1[0], 12, r2[1] - r1[1]]) : [0, 1, 0];
    const reach = 2 * (r1?.[2] ?? 8) + 3;
    for (let t = 0; t < nT; t++) {
      if (!keep[t] || cX[t] * sgn <= 0 || cY[t] > lo + reach) continue;
      if (Math.abs(NN[3 * t] * ax[0] + NN[3 * t + 1] * ax[1] + NN[3 * t + 2] * ax[2]) > 0.8) { keep[t] = 0; capFaces++; }
    }
  }
  report.capFaces = capFaces;
  const kept = keptList();
  onProgress(0.85);

  // ---- 骨架：每 1 cm 一層 ----
  const ks = slicer(PY, PX, PZ, F, Uint32Array.from(kept));
  const levels = [];
  for (let y = Math.ceil(ks.hMin); y <= Math.floor(ks.hMax); y++) {
    const segs = ks.sectionAt(y);
    levels.push({ y, all: ringOf(segs), L: ringOf(segs, ma => ma > 0), R: ringOf(segs, ma => ma <= 0) });
  }
  // 樹皮完整一圈的範圍：末端參差不齊（斜切、撕裂的邊）的地方切片會變短，褲口與腰頭只對到完整的地方
  const lenAt = (y, pick) => {
    const g = ks.sectionAt(y);
    let L = 0;
    for (let i = 0; i < g.length; i += 4) if (!pick || pick((g[i] + g[i + 2]) / 2)) L += Math.hypot(g[i + 2] - g[i], g[i + 3] - g[i + 1]);
    return L;
  };
  const legEnd = {};
  for (const [side, sgn] of [['L', 1], ['R', -1]]) {
    const lo = lowest(sgn);
    if (!Number.isFinite(lo)) throw new Error(t('有一根枝幹太短（不到 5 cm）'));
    const pick = ma => ma * sgn > 0;
    const ref = median(Array.from({ length: Math.max(0, Math.floor(-12 - (lo + 12))) + 1 }, (_, k) => lenAt(lo + 12 + k, pick)));
    let y = Math.ceil(lo);
    while (y < -12 && !(lenAt(y, pick) >= 0.85 * ref)) y++;
    legEnd[side] = y < -12 ? y : lo;
  }
  {
    const ref = median(Array.from({ length: Math.max(1, Math.floor(trunkTop - 8 - 6)) }, (_, k) => lenAt(6 + k)));
    let y = Math.floor(trunkTop);
    while (y > 8 && !(lenAt(y) >= 0.85 * ref)) y--;
    if (y > 8) trunkTop = y;
  }

  // ---- 貼圖密度、輸出 ----
  const nk = kept.length, posOut = new Float32Array(nk * 9), uvOut = new Float32Array(nk * 6);
  let area3 = 0, areaT = 0;
  kept.forEach((t, k) => {
    for (let j = 0; j < 3; j++) {
      const i = F[3 * t + j];
      posOut[9 * k + 3 * j] = X(i); posOut[9 * k + 3 * j + 1] = Y(i); posOut[9 * k + 3 * j + 2] = Z(i);
      uvOut[6 * k + 2 * j] = uv[6 * t + 2 * j]; uvOut[6 * k + 2 * j + 1] = uv[6 * t + 2 * j + 1];
    }
    const p = posOut.subarray(9 * k, 9 * k + 9), q = uvOut.subarray(6 * k, 6 * k + 6);
    const c = cross([p[3] - p[0], p[4] - p[1], p[5] - p[2]], [p[6] - p[0], p[7] - p[1], p[8] - p[2]]);
    area3 += 0.5 * Math.hypot(c[0], c[1], c[2]);
    areaT += 0.5 * Math.abs((q[2] - q[0]) * (q[5] - q[1]) - (q[3] - q[1]) * (q[4] - q[0]));
  });
  const pxPerCm = Math.sqrt(areaT * texW * texH / area3);
  const yHi = ks.hMax;
  const meta = {
    units: 'cm', pxPerCm: +pxPerCm.toFixed(1), forkY: 0, trunkTop: Math.min(trunkTop, yHi),
    legEnd, levels, triangles: nk, texture: 'bark.jpg',
    source: opts.source ?? '', name: opts.name ?? '', prep: { axis: report.axis, unit, ground, by: 'web' },
  };
  const bin = new ArrayBuffer(4 + nk * 36 + nk * 24);
  new Uint32Array(bin, 0, 1)[0] = nk;
  new Float32Array(bin, 4, nk * 9).set(posOut);
  new Float32Array(bin, 4 + nk * 36, nk * 6).set(uvOut);
  if (meta.trunkTop < 8) report.warnings.push(t('樹幹只有 {cm} cm，腰臀部分的花紋會被拉長很多', { cm: meta.trunkTop.toFixed(0) }));
  if (Math.min(-legEnd.L, -legEnd.R) < 25) report.warnings.push(t('枝幹偏短（{l}／{r} cm），褲管的花紋會被拉長很多', { l: (-legEnd.L).toFixed(0), r: (-legEnd.R).toFixed(0) }));
  report.kept = nk; report.total = nT;
  onProgress(1);
  return { meta, bin, report };
}
