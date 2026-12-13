// 把版型轉成布料模擬用的模型：
//   1. 每片版片在平面上切成三角網格（邊長約 h 公分），每條三角形邊的「原長」取自平面版型 → 布不會被拉長。
//   2. 要縫合的邊取相同點數，點對點焊成同一個質點（外側縫、股下、前襠、後襠、腰頭接縫、腰頭後中心）。
//   3. 腰頭與褲口包鬆緊帶的區域，橫向原長乘上收縮比例，模擬鬆緊帶把布收起來。
//   4. 初始位置用幾何包覆形狀（pants3d.js），再放到人台腰圍的高度。

import Delaunator from 'delaunator';
import { polylineLength } from './pattern.js';
import { buildPants3D } from './pants3d.js';
import { ringAt } from './body.js';

// 依弧長在折線上取點
function pointsAtArc(pts, arcs) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const out = [];
  let j = 1;
  for (const s of arcs) {
    while (j < pts.length - 1 && cum[j] < s) j++;
    const t = Math.min(1, Math.max(0, (s - cum[j - 1]) / (cum[j] - cum[j - 1] || 1)));
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t]);
  }
  return out;
}
const resample = (pts, n) => { const L = polylineLength(pts); return pointsAtArc(pts, Array.from({ length: n + 1 }, (_, k) => (L * k) / n)); };

function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToSegments(poly, x, y) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return d;
}

// 一片版片的平面三角網格。edges: [{name, pts(已取樣)}]，首尾相接
function meshPiece(edges, h) {
  const pts = [], edgeIdx = {};
  for (const e of edges) {
    const idx = [];
    e.pts.forEach((p, k) => {
      if (k === 0 && pts.length) { idx.push(pts.length - 1); return; }   // 與上一條邊共用端點
      pts.push(p); idx.push(pts.length - 1);
    });
    edgeIdx[e.name] = idx;
  }
  // 最後一條邊的終點就是第一個點
  const last = edges[edges.length - 1].name;
  pts.pop();
  edgeIdx[last][edgeIdx[last].length - 1] = 0;
  const nBoundary = pts.length;
  const poly = pts.slice();

  // 內部用三角格點
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const dy = h * Math.sqrt(3) / 2;
  for (let r = 0, y = y0 + dy / 2; y < y1; r++, y += dy) {
    for (let x = x0 + (r % 2 ? h / 2 : 0); x < x1; x += h) {
      if (pointInPoly(poly, x, y) && distToSegments(poly, x, y) > 0.55 * h) pts.push([x, y]);
    }
  }
  const del = Delaunator.from(pts);
  const tris = [];
  for (let t = 0; t < del.triangles.length; t += 3) {
    const a = del.triangles[t], b = del.triangles[t + 1], c = del.triangles[t + 2];
    const cx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3, cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3;
    if (!pointInPoly(poly, cx, cy)) continue;
    const L = (i, j) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    if (Math.max(L(a, b), L(b, c), L(c, a)) > 2.6 * h) continue;
    tris.push(a, b, c);
  }
  return { pts, tris, edgeIdx, nBoundary, poly };
}

export function buildClothModel(draft, body, { h = 1.6, gather = true } = {}) {
  const front = draft.pieces.find(p => p.id === 'front');
  const back = draft.pieces.find(p => p.id === 'back');
  const E = (piece, name) => piece.edges.find(e => e.name === name).pts;
  const len = (piece, name) => polylineLength(E(piece, name));
  const n = L => Math.max(2, Math.round(L / h));
  const W = draft.checks.waistTotal, wb = draft.dims.waistbandHeight, L = draft.dims.length;

  const nSide = n((len(front, 'side') + len(back, 'side')) / 2);
  const nIn = n(len(front, 'inseam'));
  const nWF = n(len(front, 'waist')), nWB = n(len(back, 'waist'));
  const nEnd = Math.max(2, Math.round(wb / h));

  const legEdges = (piece, nCrotch, nHem, nW) => [
    { name: 'waist', pts: resample(E(piece, 'waist'), nW) },
    { name: 'side', pts: resample(E(piece, 'side'), nSide) },
    { name: 'hem', pts: resample(E(piece, 'hem'), nHem) },
    { name: 'inseam', pts: resample(E(piece, 'inseam'), nIn) },
    { name: 'crotch', pts: resample(E(piece, 'crotch'), nCrotch) },
  ];
  const meshF = meshPiece(legEdges(front, n(len(front, 'crotch')), n(len(front, 'hem')), nWF), h);
  const meshB = meshPiece(legEdges(back, n(len(back, 'crotch')), n(len(back, 'hem')), nWB), h);

  // 腰頭（只模擬外側那一半，y 從 wb 到 2wb）。接縫上的點依序對到：右後→右前（反向）→左前→左後（反向）
  const LF = len(front, 'waist'), LB = len(back, 'waist');
  const seamXs = [];
  const pushSeg = (offset, segLen, cnt) => { for (let k = seamXs.length ? 1 : 0; k <= cnt; k++) seamXs.push(offset + (segLen * k) / cnt); };
  pushSeg(0, LB, nWB); pushSeg(LB, LF, nWF); pushSeg(LB + LF, LF, nWF); pushSeg(LB + 2 * LF, LB, nWB);
  const wbEdges = [
    { name: 'wbSeam', pts: seamXs.map(x => [x * W / (2 * (LF + LB)), 2 * wb]) },
    { name: 'wbEndR', pts: resample([[W, 2 * wb], [W, wb]], nEnd) },
    { name: 'wbFold', pts: resample([[W, wb], [0, wb]], seamXs.length - 1) },
    { name: 'wbEndL', pts: resample([[0, wb], [0, 2 * wb]], nEnd) },
  ];
  const meshW = meshPiece(wbEdges, h);

  // ---- 實例：左右前片、左右後片、腰頭 ----
  // 初始形狀：腰頭與褲口已經是鬆緊帶收緊後的大小（不然褲子還沒收緊就先從臀部滑下去）
  const pants = buildPants3D(draft, { gather });
  const yShift = body.waistY - wb / 2 - L;
  const instances = [
    { id: 'front-L', pieceId: 'front', isFront: true, side: 1, mesh: meshF },
    { id: 'front-R', pieceId: 'front', isFront: true, side: -1, mesh: meshF },
    { id: 'back-L', pieceId: 'back', isFront: false, side: 1, mesh: meshB },
    { id: 'back-R', pieceId: 'back', isFront: false, side: -1, mesh: meshB },
    { id: 'waistband', pieceId: 'waistband', mesh: meshW },
  ];
  let offset = 0;
  for (const inst of instances) { inst.offset = offset; offset += inst.mesh.pts.length; }

  // ---- 焊接（union-find）----
  const parent = Array.from({ length: offset }, (_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const I = id => instances.find(x => x.id === id);
  const G = (id, edge, k) => { const inst = I(id); return inst.offset + inst.mesh.edgeIdx[edge][k]; };
  const weld = (idA, eA, idB, eB, reverse = false) => {
    const a = I(idA).mesh.edgeIdx[eA], b = I(idB).mesh.edgeIdx[eB];
    if (a.length !== b.length) throw new Error(`縫邊點數不同 ${idA}.${eA}(${a.length}) ${idB}.${eB}(${b.length})`);
    for (let k = 0; k < a.length; k++) union(G(idA, eA, k), G(idB, eB, reverse ? a.length - 1 - k : k));
  };
  for (const s of ['L', 'R']) { weld(`front-${s}`, 'side', `back-${s}`, 'side'); weld(`front-${s}`, 'inseam', `back-${s}`, 'inseam'); }
  weld('front-L', 'crotch', 'front-R', 'crotch');
  weld('back-L', 'crotch', 'back-R', 'crotch');
  weld('waistband', 'wbEndL', 'waistband', 'wbEndR', true);
  {
    const ws = I('waistband').mesh.edgeIdx.wbSeam;
    // 逐段：右後（正向）、右前（反向）、左前（正向）、左後（反向）
    const segs = [['back-R', nWB, false], ['front-R', nWF, true], ['front-L', nWF, false], ['back-L', nWB, true]];
    let pos = 0;
    for (const [id, cnt, reverse] of segs) {
      for (let j = 0; j <= cnt; j++) union(I('waistband').offset + ws[pos + j], G(id, 'waist', reverse ? cnt - j : j));
      pos += cnt;
    }
  }

  // ---- 質點 ----
  const rootToP = new Map();
  const vToP = new Int32Array(offset);
  for (let i = 0; i < offset; i++) { const r = find(i); if (!rootToP.has(r)) rootToP.set(r, rootToP.size); vToP[i] = rootToP.get(r); }
  const N = rootToP.size;
  const pos = new Float64Array(N * 3), cnt = new Float64Array(N);
  for (const inst of instances) {
    inst.mesh.pts.forEach(([x, y], li) => {
      let p;
      if (inst.pieceId === 'waistband') p = pants.mapWaistband(x / W, (2 * wb - y) / wb);
      else p = pants.mapPoint(inst.isFront, inst.side, x, y);
      const g = vToP[inst.offset + li];
      pos[g * 3] += p[0]; pos[g * 3 + 1] += p[1] + yShift; pos[g * 3 + 2] += p[2]; cnt[g]++;
    });
  }
  const positions = new Float32Array(N * 3);
  for (let g = 0; g < N; g++) for (let c = 0; c < 3; c++) positions[g * 3 + c] = pos[g * 3 + c] / cnt[g];

  // ---- 三角形朝外 ----
  for (const inst of instances) {
    const tris = inst.mesh.tris;
    let score = 0;
    const P = li => { const g = vToP[inst.offset + li]; return [positions[g * 3], positions[g * 3 + 1], positions[g * 3 + 2]]; };
    for (let t = 0; t < tris.length; t += 3) {
      const a = P(tris[t]), b = P(tris[t + 1]), c = P(tris[t + 2]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
      score += nx * a[0] + nz * a[2];
    }
    inst.tris = score >= 0 ? tris.slice() : tris.map((v, i) => (i % 3 === 1 ? tris[i + 1] : i % 3 === 2 ? tris[i - 1] : v));
  }

  // ---- 褲口：鬆緊帶收口那一段（下緣往上 casing 公分）直接固定成腳踝外的一圈 ----
  // 實際上鬆緊帶把布收成很細的碎褶（約 1 cm 一個），比網格還細，模擬不出來；
  // 所以收口本身當成平整的一圈（像腰頭），上面多出來的長度與寬度交給物理去堆疊成皺褶。
  const casing = 3.5, cuffBlend = 10;
  const waistElastic = body.waist * 0.95;
  const waistRatio = gather ? Math.min(1, waistElastic / W) : 1;
  const cuffBottom = body.ankleY + 1.5;
  const legRing = (s, y) => ringAt(body.prims[s > 0 ? 1 : 2], y);
  const cuffR = s => { const r = legRing(s, cuffBottom + casing / 2); return (r.a + r.b) / 2 + 0.7; };
  const hemRatio = gather ? Math.min(1, (2 * Math.PI * cuffR(1)) / draft.dims.hemCirc) : 1;
  const xAt = (pts, y) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) return a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
    }
    return pts[pts.length - 1][0];
  };
  const pinTargets = new Map();   // 質點 → 收口圈上的位置
  if (gather) for (const inst of instances) {
    if (inst.pieceId === 'waistband') continue;
    const piece = inst.isFront ? front : back;
    const side = E(piece, 'side'), ins = E(piece, 'inseam');
    const s = inst.side;
    inst.mesh.pts.forEach(([x, y], li) => {
      if (y < L - casing - 1e-6) return;
      const g = vToP[inst.offset + li];
      if (pinTargets.has(g)) return;
      const ys = Math.min(y, L - 1e-3);
      const xs = xAt(side, ys), xi = xAt(ins, ys);
      const u = Math.min(1, Math.max(0, (xs - x) / (xs - xi || 1)));   // 0 = 外側縫、1 = 股下縫
      const th = Math.PI * u;
      const Y = cuffBottom + (L - y);
      // 收口上緣略微外擴（布從鬆緊帶裡冒出來的樣子），上面的布才會順著蓋下來，不會在接縫折成鋸齒
      const ring = legRing(s, Y), R = cuffR(s) + 0.8 * Math.max(0, (L - y) / casing - 0.4);
      pinTargets.set(g, [ring.cx + s * R * Math.cos(th), Y, ring.cz + (inst.isFront ? 1 : -1) * R * Math.sin(th)]);
    });
  }
  const elasticScale = (inst, ya) => {
    if (inst.pieceId === 'waistband') return waistRatio;
    if (ya > L - casing) return hemRatio;
    // 收口上方 cuffBlend 公分內逐漸放寬：鬆緊帶的碎褶會往上延伸一小段，布不會在接縫處突然擠成一圈
    const t = (ya - (L - casing - cuffBlend)) / cuffBlend;
    if (t > 0) { const e = t * t * (3 - 2 * t); return 1 + (hemRatio - 1) * e; }
    return 1;
  };
  const cons = new Map();   // key → [i, j, rest0, rest1, kind]
  const addCons = (inst, la, lb, kind) => {
    const ga = vToP[inst.offset + la], gb = vToP[inst.offset + lb];
    if (ga === gb) return;
    const key = ga < gb ? ga * N + gb : gb * N + ga;
    const [xa, ya] = inst.mesh.pts[la], [xb, yb] = inst.mesh.pts[lb];
    const dx = xb - xa, dy = yb - ya;
    const s = elasticScale(inst, (ya + yb) / 2);
    const r1 = Math.hypot(dx * s, dy);
    if (cons.has(key)) {
      // 同一對質點出現在兩片布上（例如腰頭接縫）：鬆緊帶那一份比較短，以它為準
      const c = cons.get(key);
      if (r1 < c[3]) c[3] = r1;
      return;
    }
    cons.set(key, [ga, gb, Math.hypot(dx, dy), r1, kind]);
  };
  for (const inst of instances) {
    const t = inst.tris;
    const edgeOpp = new Map();
    for (let k = 0; k < t.length; k += 3) {
      for (let e = 0; e < 3; e++) {
        const a = t[k + e], b = t[k + (e + 1) % 3], c = t[k + (e + 2) % 3];
        addCons(inst, a, b, 0);
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (edgeOpp.has(key)) addCons(inst, edgeOpp.get(key), c, 1); else edgeOpp.set(key, c);
      }
    }
  }
  const M = cons.size;
  const ci = new Int32Array(M), cj = new Int32Array(M), rest0 = new Float32Array(M), rest1 = new Float32Array(M), kind = new Uint8Array(M);
  let m = 0;
  for (const [a, b, r0, r1, k] of cons.values()) { ci[m] = a; cj[m] = b; rest0[m] = r0; rest1[m] = r1; kind[m] = k; m++; }

  // ---- 畫面用：每片各自一組頂點（有自己的版片座標），位置從質點複製 ----
  const render = instances.map(inst => ({
    id: inst.id, pieceId: inst.pieceId,
    map: Int32Array.from(inst.mesh.pts.map((_, li) => vToP[inst.offset + li])),
    uvs: Float32Array.from(inst.mesh.pts.flat()),
    indices: Uint32Array.from(inst.tris),
    edgeIdx: inst.mesh.edgeIdx,
  }));

  // 版片上某一點 → 所在三角形的三個質點與權重（口袋、扣子、雞眼等配件用來「黏」在布上）
  function locate(instId, x, y) {
    const inst = I(instId);
    const P = inst.mesh.pts, t = inst.tris;
    let best = null, bestD = Infinity;
    for (let k = 0; k < t.length; k += 3) {
      const a = P[t[k]], b = P[t[k + 1]], c = P[t[k + 2]];
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      const w0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
      const w1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      const w2 = 1 - w0 - w1;
      const out = Math.max(0, -w0) + Math.max(0, -w1) + Math.max(0, -w2);
      if (out < bestD) { bestD = out; best = { p: [vToP[inst.offset + t[k]], vToP[inst.offset + t[k + 1]], vToP[inst.offset + t[k + 2]]], w: [w0, w1, w2] }; }
      if (out === 0) break;
    }
    return best;
  }

  // 抽繩從腰頭前中心兩個雞眼穿出（雞眼在腰頭外側那一半的中間）
  const ropeAnchors = [W / 2 - 2, W / 2 + 2].map(x => locate('waistband', x, wb + wb / 2));

  return {
    N, positions, constraints: { ci, cj, rest0, rest1, kind, count: M }, ropeAnchors,
    pinned: [...new Set(render.find(r => r.id === 'waistband').map)],
    pinTargets: [...pinTargets].map(([g, p]) => [g, ...p]),
    render, locate, instances: instances.map(i => i.id),
    meta: { W, wb, L, waistRatio, hemRatio, yShift, h },
  };
}
