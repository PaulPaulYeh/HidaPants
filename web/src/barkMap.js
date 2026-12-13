// 樹皮立體對應：版片上的一點 → 3D 褲子上的位置 → 倒過來的樹上的位置 → 樹皮貼圖的顏色。
//
// 樹已經用 tools/prepare_tree.py 換成褲子座標（公分）：分岔點在原點，樹幹往上 = 腰臀，兩根枝幹往下 = 褲管，
// 粗枝在 +X（左腳）。兩邊都切成一層一層，各自記錄「整體」與「左右兩半」的中心與平均半徑（骨架）。
//
// 對應方式（像骨架蒙皮）：
//   高度：褲子胯下 ↔ 樹的分岔點；腰頭上緣 ↔ 樹幹末端；褲口 ↔ 枝幹末端。左右腳各自縮放（兩邊都剛好貼滿）。
//   水平：褲子在該高度的橫切面中心與半徑 ↔ 樹在對應高度的中心與半徑，按比例縮放。
//   胯下以下用「單腳 ↔ 單枝」，胯下以上用「整圈 ↔ 樹幹」，胯下上下 blend 公分之內平順混合。
//   得到的點再找樹表面上最近的點，讀那裡的貼圖座標。

const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---- 骨架：一層一層的 [中心 x, 中心 z, 半徑]，可在任意高度內插 ----
export class Skeleton {
  // levels: [{ y, all, L, R }]，每個是 [cx, cz, r] 或 null
  constructor(levels, smoothWindow = 2) {
    this.y0 = levels[0].y;
    this.dy = levels.length > 1 ? levels[1].y - levels[0].y : 1;
    this.tracks = {};
    for (const k of ['all', 'L', 'R']) {
      let arr = levels.map(l => l[k]);
      // 缺的層用最近的有效層補上
      const valid = arr.map((v, i) => (v ? i : -1)).filter(i => i >= 0);
      if (!valid.length) { this.tracks[k] = null; continue; }
      arr = arr.map((v, i) => v ?? arr[valid.reduce((b, j) => (Math.abs(j - i) < Math.abs(b - i) ? j : b), valid[0])]);
      // 半徑與中心做移動平均，去掉樹皮凹凸造成的抖動
      const n = arr.length, out = [];
      for (let i = 0; i < n; i++) {
        let s = [0, 0, 0], c = 0;
        for (let j = Math.max(0, i - smoothWindow); j <= Math.min(n - 1, i + smoothWindow); j++) { s[0] += arr[j][0]; s[1] += arr[j][1]; s[2] += arr[j][2]; c++; }
        out.push(s.map(v => v / c));
      }
      this.tracks[k] = out;
    }
  }
  at(kind, y) {
    const t = this.tracks[kind];
    const f = Math.min(t.length - 1, Math.max(0, (y - this.y0) / this.dy));
    const i = Math.min(t.length - 2, Math.floor(f)), u = f - i;
    if (t.length === 1) return t[0];
    return [lerp(t[i][0], t[i + 1][0], u), lerp(t[i][1], t[i + 1][1], u), lerp(t[i][2], t[i + 1][2], u)];
  }
}

// 褲子的骨架：從幾何包覆形狀取樣（每 1 cm 一層）
export function pantsSkeleton(pants, top) {
  const bins = new Map();
  const add = (x, y, z) => {
    const k = Math.round(y);
    if (!bins.has(k)) bins.set(k, { all: [], L: [], R: [] });
    const b = bins.get(k);
    b.all.push([x, z]); (x > 0 ? b.L : b.R).push([x, z]);
  };
  for (const p of pants.pieces) for (let i = 0; i < p.positions.length; i += 3) add(p.positions[i], p.positions[i + 1], p.positions[i + 2]);
  const ring = pts => {
    if (pts.length < 6) return null;
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x; cz += z; }
    cx /= pts.length; cz /= pts.length;
    let r = 0;
    for (const [x, z] of pts) r += Math.hypot(x - cx, z - cz);
    return [cx, cz, r / pts.length];
  };
  const levels = [];
  for (let y = 0; y <= Math.ceil(top); y++) {
    const b = bins.get(y);
    levels.push({ y, all: b ? ring(b.all) : null, L: b ? ring(b.L) : null, R: b ? ring(b.R) : null });
  }
  return new Skeleton(levels, 1);
}

// ---- 樹表面的最近點（均勻格子加速）----
export class TreeSurface {
  constructor(pos, uv, cell = 1) {
    this.pos = pos; this.uv = uv; this.cell = cell;
    const n = pos.length / 9;
    this.n = n;
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[i + c]); mx[c] = Math.max(mx[c], pos[i + c]); }
    this.min = mn;
    this.dims = mx.map((v, c) => Math.max(1, Math.ceil((v - mn[c]) / cell) + 1));
    const [nx, ny, nz] = this.dims;
    const counts = new Uint32Array(nx * ny * nz + 1);
    const each = (t, fn) => {
      const o = t * 9;
      let a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const v = pos[o + k * 3 + c]; a[c] = Math.min(a[c], v); b[c] = Math.max(b[c], v); }
      const i0 = a.map((v, c) => Math.floor((v - mn[c]) / cell)), i1 = b.map((v, c) => Math.floor((v - mn[c]) / cell));
      for (let x = i0[0]; x <= i1[0]; x++) for (let y = i0[1]; y <= i1[1]; y++) for (let z = i0[2]; z <= i1[2]; z++) fn((x * ny + y) * nz + z);
    };
    for (let t = 0; t < n; t++) each(t, c => counts[c + 1]++);
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    this.start = counts.slice();
    this.items = new Uint32Array(counts[counts.length - 1]);
    const fill = counts.slice();
    for (let t = 0; t < n; t++) each(t, c => { this.items[fill[c]++] = t; });
    this.mark = new Uint32Array(n);
    this.stamp = 0;
  }

  // 回傳 { t: 三角形編號, w: [w0, w1, w2], d: 距離 }。bound：已知最近距離的上限（越準越快）
  closest(px, py, pz, bound = Infinity) {
    const { cell, min, dims: [nx, ny, nz] } = this;
    let best = bound === Infinity ? Infinity : bound * bound, bt = -1, bw = null;
    if (bound === Infinity) {
      // 不知道上限：一圈一圈往外找到第一個三角形，當作上限
      const ci = [Math.floor((px - min[0]) / cell), Math.floor((py - min[1]) / cell), Math.floor((pz - min[2]) / cell)];
      for (let r = 0; r <= Math.max(nx, ny, nz) && bt < 0; r++) {
        for (let x = Math.max(0, ci[0] - r); x <= Math.min(nx - 1, ci[0] + r) && bt < 0; x++)
          for (let y = Math.max(0, ci[1] - r); y <= Math.min(ny - 1, ci[1] + r) && bt < 0; y++)
            for (let z = Math.max(0, ci[2] - r); z <= Math.min(nz - 1, ci[2] + r); z++) {
              const c = (x * ny + y) * nz + z;
              if (this.start[c] < this.start[c + 1]) { bt = this.items[this.start[c]]; break; }
            }
      }
      if (bt < 0) return { t: -1, w: null, d: Infinity };
      const res = closestOnTri(this.pos, bt * 9, px, py, pz);
      best = res[0] * 1.0001 + 1e-9; bt = -1;
    }
    const R = Math.sqrt(best);
    const lo = [px - R, py - R, pz - R].map((v, c) => Math.max(0, Math.floor((v - min[c]) / cell)));
    const hi = [px + R, py + R, pz + R].map((v, c) => Math.min(this.dims[c] - 1, Math.floor((v - min[c]) / cell)));
    this.stamp++;
    for (let x = lo[0]; x <= hi[0]; x++) {
      const bx0 = min[0] + x * cell, ddx = px < bx0 ? bx0 - px : px > bx0 + cell ? px - bx0 - cell : 0;
      for (let y = lo[1]; y <= hi[1]; y++) {
        const by0 = min[1] + y * cell, ddy = py < by0 ? by0 - py : py > by0 + cell ? py - by0 - cell : 0;
        for (let z = lo[2]; z <= hi[2]; z++) {
          const bz0 = min[2] + z * cell, ddz = pz < bz0 ? bz0 - pz : pz > bz0 + cell ? pz - bz0 - cell : 0;
          if (ddx * ddx + ddy * ddy + ddz * ddz > best) continue;      // 整格都比目前最近的遠
          const c = (x * ny + y) * nz + z;
          for (let k = this.start[c]; k < this.start[c + 1]; k++) {
            const t = this.items[k];
            if (this.mark[t] === this.stamp) continue;
            this.mark[t] = this.stamp;
            const res = closestOnTri(this.pos, t * 9, px, py, pz);
            if (res[0] < best) { best = res[0]; bt = t; bw = [res[1], res[2], res[3]]; }
          }
        }
      }
    }
    return { t: bt, w: bw, d: Math.sqrt(best) };
  }

  // 從 (ox,oy,oz) 沿方向 (dx,dy,dz)（不必是單位向量）射出，回傳第一個打到的三角形；沒打到回傳 null
  raycast(ox, oy, oz, dx, dy, dz, maxDist = 60) {
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    const { cell, min, dims: [nx, ny, nz] } = this;
    // 起點先移到格子範圍內
    let t0 = 0;
    const tEnter = [0, 1, 2].map(c => {
      const o = [ox, oy, oz][c], d = [dx, dy, dz][c], lo = min[c], hi = min[c] + [nx, ny, nz][c] * cell;
      if (Math.abs(d) < 1e-12) return (o < lo || o > hi) ? [Infinity, -Infinity] : [-Infinity, Infinity];
      const a = (lo - o) / d, b = (hi - o) / d;
      return [Math.min(a, b), Math.max(a, b)];
    });
    t0 = Math.max(0, ...tEnter.map(e => e[0]));
    const t1 = Math.min(maxDist, ...tEnter.map(e => e[1]));
    if (t0 > t1) return null;
    let x = ox + dx * (t0 + 1e-6), y = oy + dy * (t0 + 1e-6), z = oz + dz * (t0 + 1e-6);
    let ix = Math.min(nx - 1, Math.max(0, Math.floor((x - min[0]) / cell)));
    let iy = Math.min(ny - 1, Math.max(0, Math.floor((y - min[1]) / cell)));
    let iz = Math.min(nz - 1, Math.max(0, Math.floor((z - min[2]) / cell)));
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const next = (i, s, o, d, c) => (Math.abs(d) < 1e-12 ? Infinity : ((min[c] + (i + (s > 0 ? 1 : 0)) * cell) - o) / d);
    let tx = next(ix, sx, ox, dx, 0), ty = next(iy, sy, oy, dy, 1), tz = next(iz, sz, oz, dz, 2);
    const ddx = Math.abs(cell / dx), ddy = Math.abs(cell / dy), ddz = Math.abs(cell / dz);
    let best = Infinity, bt = -1, bw = null, tCell = t0;
    this.stamp++;
    while (true) {
      const c = (ix * ny + iy) * nz + iz;
      for (let k = this.start[c]; k < this.start[c + 1]; k++) {
        const t = this.items[k];
        if (this.mark[t] === this.stamp) continue;
        this.mark[t] = this.stamp;
        const h = rayTri(this.pos, t * 9, ox, oy, oz, dx, dy, dz);
        if (h && h[0] > 0 && h[0] < best) { best = h[0]; bt = t; bw = [1 - h[1] - h[2], h[1], h[2]]; }
      }
      const tNext = Math.min(tx, ty, tz);
      if (bt >= 0 && best <= tNext) break;          // 這一格裡已經有比下一格更近的交點
      if (tNext > t1) break;
      if (tx <= ty && tx <= tz) { ix += sx; tx += ddx; if (ix < 0 || ix >= nx) break; }
      else if (ty <= tz) { iy += sy; ty += ddy; if (iy < 0 || iy >= ny) break; }
      else { iz += sz; tz += ddz; if (iz < 0 || iz >= nz) break; }
      tCell = tNext;
    }
    return bt >= 0 ? { t: bt, w: bw, d: best } : null;
  }

  uvAt({ t, w }) {
    const o = t * 6, U = this.uv;
    return [U[o] * w[0] + U[o + 2] * w[1] + U[o + 4] * w[2], U[o + 1] * w[0] + U[o + 3] * w[1] + U[o + 5] * w[2]];
  }
}

// 射線與三角形（Möller–Trumbore），回傳 [t, u, v] 或 null（兩面都算）
function rayTri(P, o, ox, oy, oz, dx, dy, dz) {
  const e1x = P[o + 3] - P[o], e1y = P[o + 4] - P[o + 1], e1z = P[o + 5] - P[o + 2];
  const e2x = P[o + 6] - P[o], e2y = P[o + 7] - P[o + 1], e2z = P[o + 8] - P[o + 2];
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = ox - P[o], ty = oy - P[o + 1], tz = oz - P[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  return [(e2x * qx + e2y * qy + e2z * qz) * inv, u, v];
}

// 點到三角形的最近點（Ericson, Real-Time Collision Detection 5.1.5），回傳 [距離², w0, w1, w2]
function closestOnTri(P, o, px, py, pz) {
  const ax = P[o], ay = P[o + 1], az = P[o + 2];
  const abx = P[o + 3] - ax, aby = P[o + 4] - ay, abz = P[o + 5] - az;
  const acx = P[o + 6] - ax, acy = P[o + 7] - ay, acz = P[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let v, w;
  const out = (u, v, w) => {
    const qx = ax + abx * v + acx * w, qy = ay + aby * v + acy * w, qz = az + abz * v + acz * w;
    return [(px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2, u, v, w];
  };
  if (d1 <= 0 && d2 <= 0) return out(1, 0, 0);
  const bpx = px - P[o + 3], bpy = py - P[o + 4], bpz = pz - P[o + 5];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out(0, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); return out(1 - v, v, 0); }
  const cpx = px - P[o + 6], cpy = py - P[o + 7], cpz = pz - P[o + 8];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out(0, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { w = d2 / (d2 - d6); return out(1 - w, 0, w); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return out(0, 1 - w, w); }
  const den = 1 / (va + vb + vc);
  v = vb * den; w = vc * den;
  return out(1 - v - w, v, w);
}

export const DEFAULT_PLACEMENT = {
  swapLegs: false,     // true：粗枝改到右腳
  rotate: 0,           // 繞著樹的軸轉動（度），決定哪一面樹皮朝正面
  shift: 0,            // 花紋上下移動（公分，正值 = 花紋往上移，等於取樹上靠枝幹那一側的部分）
  zoom: 1,             // 花紋放大（≥ 1）：只取樹的一部分，放大貼滿
  blend: 6,            // 胯下上下混合的範圍（公分）
};

// ---- 建立對應函數：褲子 3D 點（包覆形狀座標，褲口 Y = 0）→ 樹上的點 ----
export function makeBarkMapper(tree, pants, draft, placement = {}) {
  const o = { ...DEFAULT_PLACEMENT, ...placement };
  const wb = draft.dims.waistbandHeight;
  const top = pants.length + wb, crotch = pants.length - pants.crotchY;   // crotchY 是版片座標（從上緣量），換成 3D 高度
  const P = pantsSkeleton(pants, top);
  const T = tree.skeleton;
  const rot = (o.rotate * Math.PI) / 180, cr = Math.cos(rot), sr = Math.sin(rot);

  // 高度對應（分段線性，以胯下 ↔ 分岔點為準）
  const treeY = (y, kind) => {
    let ty;
    if (y >= crotch) ty = ((y - crotch) / (top - crotch)) * tree.trunkTop;
    else ty = ((crotch - y) / crotch) * tree.legEnd[kind];
    ty = ty / o.zoom - o.shift;
    // 超出樹的範圍就停在樹的末端（不會取到樹以外的地方）
    return Math.min(tree.trunkTop, Math.max(tree.legEnd[kind], ty));
  };
  const mapWith = (x, y, z, kind, legSide) => {
    const ty = treeY(y, legSide);
    const pr = P.at(kind, y), tr = T.at(kind, ty);
    const k = tr[2] / Math.max(1, pr[2]);
    let dx = (x - pr[0]) * k, dz = (z - pr[1]) * k;
    [dx, dz] = [dx * cr - dz * sr, dx * sr + dz * cr];      // 繞軸旋轉（俯視）
    return [tr[0] + dx, ty, tr[1] + dz, tr[0], tr[1]];     // 最後兩個是樹在這個高度的中心（射線起點）
  };

  return function map(x, y, z, side) {
    // 換腳：樹繞垂直軸轉 180°（等於把褲子的點轉 180° 再去對），粗枝就到右腳；樹皮不會變成鏡像
    if (o.swapLegs) { x = -x; z = -z; side = -side; }
    const lk = side > 0 ? 'L' : 'R';
    const w = smooth((y - (crotch - o.blend)) / (2 * o.blend));
    if (w <= 0) return mapWith(x, y, z, lk, lk);
    if (w >= 1) return mapWith(x, y, z, 'all', lk);
    const a = mapWith(x, y, z, lk, lk), b = mapWith(x, y, z, 'all', lk);
    return a.map((v, i) => lerp(v, b[i], w));
  };
}

// 樹上的點 q = [x, y, z, 中心x, 中心z] → 樹皮表面：從中心軸往外射到樹皮；沒打到（樹皮破洞）就找最近點
// 從樹的外面往中心軸射（像拿投影機從外面照），打到的第一個點就是那裡的樹皮；
// 射線打得太斜（分岔內側常見）時，改從中心往外射；都沒打到才找最近點
export function hitTree(tree, q, prev = null) {
  const s = tree.surface;
  const near = prev ? prev.d + Math.hypot(q[0] - prev.q[0], q[1] - prev.q[1], q[2] - prev.q[2]) : Infinity;
  const dx = q[0] - q[3], dz = q[2] - q[4], L = Math.hypot(dx, dz);
  if (L > 1e-3) {
    const ux = dx / L, uz = dz / L, far = L + 25;
    const h = s.raycast(q[3] + ux * far, q[1], q[4] + uz * far, -ux, 0, -uz, far);
    if (h && rayCos(s.pos, h.t * 9, ux, uz) > 0.3) return h;
    const h2 = s.raycast(q[3], q[1], q[4], ux, 0, uz);
    if (h2 && rayCos(s.pos, h2.t * 9, ux, uz) > 0.3) return h2;
    if (h || h2) return h ?? h2;
  }
  const c = s.closest(q[0], q[1], q[2], near + 1e-3);
  return c.t >= 0 ? c : s.closest(q[0], q[1], q[2]);
}

function rayCos(P, o, dx, dz) {
  const ax = P[o + 3] - P[o], ay = P[o + 4] - P[o + 1], az = P[o + 5] - P[o + 2];
  const bx = P[o + 6] - P[o], by = P[o + 7] - P[o + 1], bz = P[o + 8] - P[o + 2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  return Math.abs(nx * dx + nz * dz) / (Math.hypot(nx, ny, nz) || 1);
}

export function loadTree(meta, buffer) {
  const n = new Uint32Array(buffer, 0, 1)[0];
  const pos = new Float32Array(buffer, 4, n * 9);
  const uv = new Float32Array(buffer, 4 + n * 36, n * 6);
  return {
    meta, pos, uv,
    skeleton: new Skeleton(meta.levels),
    trunkTop: meta.trunkTop,
    legEnd: { L: meta.legEnd.L + 1, R: meta.legEnd.R + 1 },    // 枝幹末端留 1 cm，避開切口
    surface: new TreeSurface(pos, uv),
  };
}
