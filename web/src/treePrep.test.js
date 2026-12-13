// treePrep：用圓柱拼一個 Y 字樹枝，故意躺著擺、單位用公釐，看能不能找回分岔與方向
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareTree, sectionComponents } from './treePrep.js';

// 沿著 a→b 的圓柱（三角形湯），半徑 r
function tube(a, b, r, seg = 24, rings = 40) {
  const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d), t = d.map(v => v / L);
  const u = Math.abs(t[2]) < 0.9 ? [t[1], -t[0], 0] : [0, t[2], -t[1]];
  const ul = Math.hypot(...u); u.forEach((v, i) => (u[i] = v / ul));
  const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
  const P = (k, j) => { const c = a.map((v, i) => v + d[i] * k / rings), ang = 2 * Math.PI * j / seg;
    return c.map((v, i) => v + r * (Math.cos(ang) * u[i] + Math.sin(ang) * w[i])); };
  const tris = [];
  for (let k = 0; k < rings; k++) for (let j = 0; j < seg; j++) {
    const p00 = P(k, j), p01 = P(k, j + 1), p10 = P(k + 1, j), p11 = P(k + 1, j + 1);
    tris.push([p00, p10, p11], [p00, p11, p01]);
  }
  return tris;
}

test('Y 字樹枝：躺著、公釐，也找得到分岔；粗枝在 +X', () => {
  // 原本（公分、Y 向上）：樹幹 0→40，分岔在 40，粗枝往 -X 上去、細枝往 +X 上去，各 60 cm
  const tris = [
    ...tube([0, 0, 0], [0, 42, 0], 10),
    ...tube([0, 38, 0], [-25, 100, 0], 8),
    ...tube([0, 38, 0], [25, 100, 0], 6),
  ];
  // 躺著：(x, y, z) → (y, -x, z)，再換成公釐
  const pos = new Float32Array(tris.length * 9), uv = new Float32Array(tris.length * 6);
  tris.forEach((tr, k) => tr.forEach(([x, y, z], j) => { pos.set([y * 10, -x * 10, z * 10], 9 * k + 3 * j); uv.set([0.5, 0.5], 6 * k + 2 * j); }));
  const { meta, report } = prepareTree(pos, uv, { texW: 1024, texH: 1024 });
  assert.equal(report.unit, 'mm');
  assert.equal(report.axis, '+x');
  assert.ok(report.branchRadius.thick > report.branchRadius.thin);
  // 粗枝在褲子 +X（左腳）：枝幹中段的左邊半徑比較大
  const lv = meta.levels.find(l => l.y === -30);
  assert.ok(lv.L[2] > lv.R[2], `L ${lv.L[2]} R ${lv.R[2]}`);
  assert.ok(Math.abs(lv.L[2] - 8) < 1 && Math.abs(lv.R[2] - 6) < 1);
  // 沒有地面：樹幹只去掉末端 1.5 cm；兩根枝幹要到約 58 cm 才真正分開（分岔 = 開始分成兩塊的地方）
  assert.equal(report.ground, false);
  assert.ok(meta.trunkTop > 50 && meta.trunkTop < 62, `trunkTop ${meta.trunkTop}`);
  assert.ok(meta.legEnd.L < -35 && meta.legEnd.R < -35);
});

test('切片連通：兩個分開的圓是兩塊', () => {
  const segs = [];
  for (const cx of [-10, 10]) for (let j = 0; j < 32; j++) {
    const a = 2 * Math.PI * j / 32, b = 2 * Math.PI * (j + 1) / 32;
    segs.push(cx + 4 * Math.cos(a), 4 * Math.sin(a), cx + 4 * Math.cos(b), 4 * Math.sin(b));
  }
  const c = sectionComponents(segs);
  assert.equal(c.length, 2);
  assert.ok(Math.abs(c[0].r - 4) < 0.1);
});
