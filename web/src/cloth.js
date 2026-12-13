// 布料物理求解器（XPBD，小步長版本）。
// 每個畫面切成很多小步：先受重力預測位置 → 投影約束（布不拉長、可以彎）→ 人台碰撞與摩擦 → 更新速度。
// 另外模擬兩條抽繩：從腰頭前中心的雞眼垂下來。

import { collide } from './body.js';

export const DEFAULTS = {
  gravity: -981,           // cm/s²
  substeps: 20,
  iterations: 2,           // 每個小步內約束投影幾輪
  stretchCompliance: 2e-8, // 越小越不會被拉長
  bendCompliance: 2e-3,    // 越大越軟（針織布偏軟）
  compressCompliance: 1e-6, // 被壓縮時比拉長軟一些 → 多出來的布會拱起變成皺褶
  damping: 1.2,            // 每秒衰減
  settleAfter: 1.2,        // 幾秒後進入穩定階段（阻尼加大，讓布靜下來）
  settleDamping: 9,
  maxSpeed: 250,           // 速度上限（cm/s），避免數值爆衝
  friction: 0.55,
  thickness: 0.35,         // 布與人台的距離
  elasticRamp: 0.1,        // 鬆緊帶在幾秒內收緊
  pinRamp: 0.35,           // 褲口收口在幾秒內移到腳踝
  ropeLength: 19,          // 每條抽繩露在外面的長度
  ropeSegment: 1.0,
  lockAt: 6,               // 繩扣在抽繩第幾公分
  lockGap: 0.7,            // 繩扣裡兩條繩子的間距
};

export class ClothSim {
  constructor(model, body, opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.body = body;
    const N = model.N;
    this.N = N;
    this.x = Float32Array.from(model.positions);
    this.prev = Float32Array.from(model.positions);
    this.v = new Float32Array(N * 3);
    const c = model.constraints;
    this.c = c;
    this.rest = Float32Array.from(c.rest0);
    this.time = 0;
    this.tmp = new Float64Array(6);
    // 鬆緊腰頭箍在腰上：腰頭的質點固定（先推到人台表面外），其餘自由垂墜
    this.w = new Float32Array(N).fill(1);
    for (const g of model.pinned ?? []) {
      this.w[g] = 0;
      const k = g * 3;
      if (collide(body, this.x[k], this.x[k + 1], this.x[k + 2], this.o.thickness + 0.2, this.tmp)) { this.x[k] = this.tmp[0]; this.x[k + 2] = this.tmp[2]; }
      this.prev[k] = this.x[k]; this.prev[k + 2] = this.x[k + 2];
    }
    // 褲口收口：固定質點，從初始位置平順移到腳踝外的一圈
    this.pins = (model.pinTargets ?? []).map(([g, x, y, z]) => {
      this.w[g] = 0;
      return { g, from: [this.x[g * 3], this.x[g * 3 + 1], this.x[g * 3 + 2]], to: [x, y, z] };
    });

    // 抽繩：兩條，固定點在雞眼位置（黏在腰頭的三角形上）
    this.ropes = (model.ropeAnchors ?? []).map(anchor => {
      const n = Math.round(this.o.ropeLength / this.o.ropeSegment) + 1;
      const a = this.anchorPos(anchor);
      const x = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { x[i * 3] = a[0]; x[i * 3 + 1] = a[1] - i * this.o.ropeSegment; x[i * 3 + 2] = a[2] + 1.2; }
      return { anchor, n, x, prev: Float32Array.from(x) };
    });
  }

  anchorPos({ p, w, lift = 0.4 }) {
    const X = this.x;
    const pt = [0, 0, 0];
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) pt[c] += X[p[k] * 3 + c] * w[k];
    // 三角形法線
    const a = p[0] * 3, b = p[1] * 3, d = p[2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2];
    const vx = X[d] - X[a], vy = X[d + 1] - X[a + 1], vz = X[d + 2] - X[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    // 讓法線朝外（遠離身體中心軸）
    const s = (nx * pt[0] + nz * pt[2]) >= 0 ? 1 : -1;
    return [pt[0] + s * lift * nx / nl, pt[1] + s * lift * ny / nl, pt[2] + s * lift * nz / nl];
  }

  step(dt = 1 / 60) {
    const o = this.o, N = this.N, X = this.x, P = this.prev, V = this.v;
    const { ci, cj, rest0, rest1, kind, count } = this.c;
    const h = dt / o.substeps;
    const out = this.tmp;
    for (let s = 0; s < o.substeps; s++) {
      this.time += h;
      const ramp = Math.min(1, this.time / o.elasticRamp);
      const dampRate = this.time > o.settleAfter ? o.settleDamping : o.damping;
      const damp = Math.max(0, 1 - dampRate * h);
      const Wt = this.w;
      if (this.pins.length && this.time <= o.pinRamp + h) {
        const t = Math.min(1, this.time / o.pinRamp), e = t * t * (3 - 2 * t);
        for (const { g, from, to } of this.pins) for (let c = 0; c < 3; c++) X[g * 3 + c] = from[c] + (to[c] - from[c]) * e;
      }
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        if (Wt[i] === 0) { P[k] = X[k]; P[k + 1] = X[k + 1]; P[k + 2] = X[k + 2]; continue; }
        V[k + 1] += o.gravity * h;
        P[k] = X[k]; P[k + 1] = X[k + 1]; P[k + 2] = X[k + 2];
        X[k] += V[k] * h; X[k + 1] += V[k + 1] * h; X[k + 2] += V[k + 2] * h;
      }
      const aS = o.stretchCompliance / (h * h), aB = o.bendCompliance / (h * h), aC = o.compressCompliance / (h * h);
      for (let it = 0; it < o.iterations; it++) {
      const forward = (s + it) % 2 === 0;
      for (let q = 0; q < count; q++) {
        const m = forward ? q : count - 1 - q;
        const a = ci[m] * 3, b = cj[m] * 3;
        const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2];
        const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (L < 1e-9) continue;
        const r = rest0[m] + (rest1[m] - rest0[m]) * ramp;
        const C = L - r;
        // 彎曲：被折近（C < 0）時很軟，布容易對折；被撐開時正常
        const alpha = kind[m] ? (C < 0 ? aB * 10 : aB) : (C < 0 ? aC : aS);
        const wa = Wt[ci[m]], wb = Wt[cj[m]];
        if (wa + wb === 0) continue;
        const lambda = -C / (wa + wb + alpha);
        const f = lambda / L;
        X[a] -= dx * f * wa; X[a + 1] -= dy * f * wa; X[a + 2] -= dz * f * wa;
        X[b] += dx * f * wb; X[b + 1] += dy * f * wb; X[b + 2] += dz * f * wb;
      }
      }
      // 人台碰撞＋摩擦
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        if (Wt[i] === 0) continue;
        if (collide(this.body, X[k], X[k + 1], X[k + 2], o.thickness, out)) {
          X[k] = out[0]; X[k + 2] = out[2];
          // 摩擦：去掉一部分沿表面的位移
          const dx = X[k] - P[k], dy = X[k + 1] - P[k + 1], dz = X[k + 2] - P[k + 2];
          const dn = dx * out[3] + dz * out[5];
          const tx = dx - dn * out[3], ty = dy, tz = dz - dn * out[5];
          X[k] -= tx * o.friction; X[k + 1] -= ty * o.friction; X[k + 2] -= tz * o.friction;
        }
        if (X[k + 1] < 0.2) X[k + 1] = 0.2;   // 地面
      }
      const vmax = o.maxSpeed;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        let vx = (X[k] - P[k]) / h * damp, vy = (X[k + 1] - P[k + 1]) / h * damp, vz = (X[k + 2] - P[k + 2]) / h * damp;
        const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (sp > vmax) { const f = vmax / sp; vx *= f; vy *= f; vz *= f; }
        V[k] = vx; V[k + 1] = vy; V[k + 2] = vz;
      }
      this.stepRopes(h);
    }
  }

  stepRopes(h) {
    const o = this.o, out = this.tmp;
    for (const r of this.ropes) {
      const { n, x, prev } = r;
      const a = this.anchorPos(r.anchor);
      for (let i = 1; i < n; i++) {
        const k = i * 3;
        const vx = (x[k] - prev[k]) * 0.995, vy = (x[k + 1] - prev[k + 1]) * 0.995, vz = (x[k + 2] - prev[k + 2]) * 0.995;
        prev[k] = x[k]; prev[k + 1] = x[k + 1]; prev[k + 2] = x[k + 2];
        x[k] += vx; x[k + 1] += vy + o.gravity * h * h; x[k + 2] += vz;
      }
      x[0] = a[0]; x[1] = a[1]; x[2] = a[2];
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < n - 1; i++) {
          const p = i * 3, q = p + 3;
          const dx = x[q] - x[p], dy = x[q + 1] - x[p + 1], dz = x[q + 2] - x[p + 2];
          const L = Math.hypot(dx, dy, dz) || 1e-9;
          const C = (L - o.ropeSegment) / L;
          if (i === 0) { x[q] -= dx * C; x[q + 1] -= dy * C; x[q + 2] -= dz * C; }
          else { x[p] += dx * C * 0.5; x[p + 1] += dy * C * 0.5; x[p + 2] += dz * C * 0.5; x[q] -= dx * C * 0.5; x[q + 1] -= dy * C * 0.5; x[q + 2] -= dz * C * 0.5; }
        }
        // 抽繩不能穿進褲子：用褲子的質點當作小球推開（只看附近的點）
        for (let i = 1; i < n; i++) {
          const k = i * 3;
          if (collide(this.body, x[k], x[k + 1], x[k + 2], o.thickness + 1.0, out)) { x[k] = out[0]; x[k + 2] = out[2]; }
          if (x[k + 1] < 0.4) x[k + 1] = 0.4;
        }
        this.ropeVsCloth(r);
      }
    }
    this.applyLock();
  }

  // 繩扣：兩條抽繩在同一個位置穿過木頭繩扣，所以那一點被夾在一起
  applyLock() {
    if (this.ropes.length !== 2) return;
    const o = this.o, k = o.lockAt * 3;
    const A = this.ropes[0].x, B = this.ropes[1].x;
    if (k >= A.length) return;
    const mx = (A[k] + B[k]) / 2, my = (A[k + 1] + B[k + 1]) / 2, mz = (A[k + 2] + B[k + 2]) / 2;
    let dx = B[k] - A[k], dz = B[k + 2] - A[k + 2];
    const d = Math.hypot(dx, dz) || 1;
    dx = (dx / d) * o.lockGap / 2; dz = (dz / d) * o.lockGap / 2;
    A[k] = mx - dx; A[k + 1] = my; A[k + 2] = mz - dz;
    B[k] = mx + dx; B[k + 1] = my; B[k + 2] = mz + dz;
  }

  // 抽繩與布：把繩子推到布的外側（用一個粗略的空間格子找附近的布質點）
  ropeVsCloth(r) {
    if (!this.grid || this.gridAge++ > 6) this.buildGrid();
    const { x, n } = r, X = this.x, cell = this.cellSize, R = 1.0;
    for (let i = 2; i < n; i++) {
      const k = i * 3;
      const gx = Math.floor(x[k] / cell), gy = Math.floor(x[k + 1] / cell), gz = Math.floor(x[k + 2] / cell);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
        const list = this.grid.get(`${gx + ox},${gy + oy},${gz + oz}`);
        if (!list) continue;
        for (const j of list) {
          const m = j * 3;
          const dx = x[k] - X[m], dy = x[k + 1] - X[m + 1], dz = x[k + 2] - X[m + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < R * R && d2 > 1e-9) {
            // 往外推（離身體中心軸的方向）
            const d = Math.sqrt(d2), push = (R - d);
            let nx = X[m], nz = X[m + 2];
            const nl = Math.hypot(nx, nz) || 1;
            x[k] += (nx / nl) * push; x[k + 2] += (nz / nl) * push;
          }
        }
      }
    }
  }

  buildGrid() {
    this.cellSize = 2;
    this.gridAge = 0;
    this.grid = new Map();
    const X = this.x;
    for (let i = 0; i < this.N; i++) {
      const k = i * 3;
      if (X[k + 1] < this.body.waistY - 40) continue;   // 抽繩只會碰到腰臀附近
      const key = `${Math.floor(X[k] / 2)},${Math.floor(X[k + 1] / 2)},${Math.floor(X[k + 2] / 2)}`;
      let l = this.grid.get(key);
      if (!l) this.grid.set(key, (l = []));
      l.push(i);
    }
  }

  kinetic() {
    let e = 0;
    for (let i = 0; i < this.v.length; i++) e += this.v[i] * this.v[i];
    return e / this.N;
  }
}
