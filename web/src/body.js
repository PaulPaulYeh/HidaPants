// 參數化人台（下半身）：依尺寸表建立，用來讓布料碰撞、受重力垂墜。
// 單位公分，Y 向上（地面 Y = 0），Z 向前，X 向穿著者左手邊。
// 人台由幾個「沿高度變化的橢圓柱」組成：軀幹一個、左右腿各一個（大腿頂端藏在軀幹裡，聯集起來就是臀部到胯下的形狀）。

// 已知周長與長短軸比例，求橢圓半軸（Ramanujan 近似）
export function ellipseAxes(circ, ratio) {
  const r = ratio;
  const b = circ / (Math.PI * (3 * (r + 1) - Math.sqrt((3 * r + 1) * (r + 3))));
  return [r * b, b];
}

const mid = r => (r[0] + r[1]) / 2;

export function buildBody(chart) {
  const waist = mid(chart.waist), hip = mid(chart.hip);
  const crotchY = chart.inseam + 4;                // 胯下離地高度
  const waistY = crotchY + chart.rise;             // 腰圍線高度
  const hipY = waistY - chart.rise * 0.68;         // 臀圍最寬處
  const kneeY = crotchY * 0.6;
  const ankleY = 9;

  const ring = (y, circ, ratio, cx = 0, cz = 0) => { const [a, b] = ellipseAxes(circ, ratio); return { y, cx, cz, a, b }; };

  const torso = [
    // 軀幹底部收在胯下高度（大腿根），收成圓弧，不往下凸到兩腿之間，否則會頂到褲襠
    { y: crotchY - 0.5, cx: 0, cz: -1, a: 0.5, b: 0.3 },
    ring(crotchY + 1, hip * 0.45, 1.6, 0, -1),
    ring(crotchY + 5, hip * 0.86, 1.45, 0, -1.5),
    ring(hipY, hip, 1.32, 0, -2),
    ring(hipY + (waistY - hipY) * 0.5, (hip + waist) / 2 + 1, 1.32, 0, -1),
    ring(waistY, waist, 1.33, 0, 0),
    ring(waistY + 10, waist * 1.03, 1.3, 0, 0.5),
    ring(waistY + 22, waist * 1.12, 1.35, 0, 0.5),
  ];

  const thigh = hip * 0.57, knee = hip * 0.37, calf = hip * 0.36, ankle = hip * 0.22 + 1;
  const tR = thigh / (2 * Math.PI);
  const leg = s => [
    { y: 0, cx: s * 9.5, cz: 5, a: 4.6, b: 12 },                 // 腳掌
    ring(ankleY - 3, ankle * 1.25, 0.6, s * 9.5, 2),
    ring(ankleY, ankle, 1.0, s * 9.5, 0),
    ring(ankleY + 14, ankle * 1.25, 1.0, s * 9.6, 0),
    ring(kneeY - 12, calf, 1.05, s * 9.8, -0.5),
    ring(kneeY, knee, 1.05, s * 10, 0),
    ring(crotchY - 15, hip * 0.53, 1.0, s * (tR * 0.92 + 2.8), -0.5),
    ring(crotchY, thigh, 1.0, s * (tR + 2.2), -1),
    ring(hipY, thigh * 1.05, 1.0, s * (tR + 1.0), -1.5),
  ];

  const prims = [torso, leg(1), leg(-1)];
  return { prims, waistY, hipY, crotchY, kneeY, ankleY, waist, hip, chart };
}

// 某個橢圓柱在高度 y 的橫切面
export function ringAt(rings, y) {
  if (y < rings[0].y || y > rings[rings.length - 1].y) return null;
  let i = 1;
  while (i < rings.length - 1 && rings[i].y < y) i++;
  const a = rings[i - 1], b = rings[i];
  const t = (y - a.y) / (b.y - a.y || 1);
  return { cx: a.cx + (b.cx - a.cx) * t, cz: a.cz + (b.cz - a.cz) * t, a: a.a + (b.a - a.a) * t, b: a.b + (b.b - a.b) * t };
}

// 把點推到人台表面外 margin 公分處。回傳 true 表示有碰到（呼叫端拿來算摩擦）。
// out[0..2] 是推出後的位置，out[3..5] 是法線
const SMOOTH = 1.5;   // 平滑聯集的圓角大小（公分）：大腿與軀幹交界、胯下縫隙會被填成圓滑的弧面

// 點到人台表面的（近似）有號距離：各柱體距離取平滑最小值，法線取加權平均 → 推的方向連續，不會在縫隙裡跳來跳去
export function bodyDistance(body, x, y, z, out) {
  let sum = 0, nx = 0, nz = 0, dmin = Infinity;
  for (const rings of body.prims) {
    const r = ringAt(rings, y);
    if (!r) continue;
    const dx = x - r.cx, dz = z - r.cz;
    const q = Math.hypot(dx / r.a, dz / r.b);
    const reff = q < 1e-6 ? Math.min(r.a, r.b) : Math.hypot(dx, dz) / q;   // 沿這個方向的半徑
    const d = (q - 1) * reff;
    if (d > 3 * SMOOTH + 6) continue;
    let gx = dx / (r.a * r.a), gz = dz / (r.b * r.b);
    const gl = Math.hypot(gx, gz) || 1;
    gx /= gl; gz /= gl;
    if (dmin === Infinity) dmin = d;
    const w = Math.exp(-(d - Math.min(dmin, d)) / SMOOTH);
    if (d < dmin) { const scale = Math.exp(-(dmin - d) / SMOOTH); sum *= scale; nx *= scale; nz *= scale; dmin = d; }
    sum += w; nx += w * gx; nz += w * gz;
  }
  if (sum === 0) return Infinity;
  const nl = Math.hypot(nx, nz) || 1;
  out[3] = nx / nl; out[4] = 0; out[5] = nz / nl;
  return dmin - SMOOTH * Math.log(sum);
}

// 把點推到人台表面外 margin 公分處。回傳 true 表示有碰到（呼叫端拿來算摩擦）。out[0..2] 位置，out[3..5] 法線
export function collide(body, x, y, z, margin, out) {
  const d = bodyDistance(body, x, y, z, out);
  if (d >= margin) { out[0] = x; out[1] = y; out[2] = z; return false; }
  const push = margin - d;
  out[0] = x + out[3] * push; out[1] = y; out[2] = z + out[5] * push;
  return true;
}

// 畫面用的人台網格：每個橢圓柱拉成一根管子
export function bodyMesh(body, seg = 40) {
  const meshes = [];
  for (const rings of body.prims) {
    const positions = [], indices = [];
    const ys = [];
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < 4; k++) ys.push(rings[i].y + (rings[i + 1].y - rings[i].y) * k / 4);
    ys.push(rings[rings.length - 1].y);
    for (const y of ys) {
      const r = ringAt(rings, y);
      for (let j = 0; j <= seg; j++) {
        const t = (j / seg) * Math.PI * 2;
        positions.push(r.cx + r.a * Math.cos(t), y, r.cz + r.b * Math.sin(t));
      }
    }
    for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    meshes.push({ positions, indices });
  }
  return meshes;
}
