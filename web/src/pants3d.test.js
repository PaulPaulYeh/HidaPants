import test from 'node:test';
import assert from 'node:assert/strict';
import { draftTrousers, SIZES } from './pattern.js';
import { buildPants3D, rowStretch } from './pants3d.js';

for (const size of SIZES) {
  test(`${size}：3D 褲子橫向不拉伸、左右對稱`, () => {
    const m = buildPants3D(draftTrousers({ size }), { gather: false });
    assert.equal(m.pieces.length, 5);
    for (const p of m.pieces.filter(p => p.pieceId !== 'waistband')) {
      const crotch = m.crotchY;
      for (const [y, r] of rowStretch(p)) {
        if (Math.abs(y - crotch) < 8) continue;   // 股下附近刻意用比例分配
        assert.ok(Math.abs(r - 1) < 0.03, `${p.id} y=${y.toFixed(1)} stretch ${r}`);
      }
      assert.ok(p.positions.every(Number.isFinite), `${p.id} NaN`);
    }
    const L = m.pieces.find(p => p.id === 'front-L'), R = m.pieces.find(p => p.id === 'front-R');
    for (let i = 0; i < L.positions.length; i += 3) {
      assert.ok(Math.abs(L.positions[i] + R.positions[i]) < 1e-9);
      assert.ok(Math.abs(L.positions[i + 2] - R.positions[i + 2]) < 1e-9);
    }
  });
}

test('前後片在外側縫與股下對齊（同一高度的 3D 點重合）', () => {
  const m = buildPants3D(draftTrousers({ size: 'M' }), { gather: false });
  const F = m.pieces.find(p => p.id === 'front-L'), B = m.pieces.find(p => p.id === 'back-L');
  // 外側縫：每一列最後一個點（x 最大）
  const sideF = [], sideB = [];
  for (let r = 0; r < F.rows; r++) { const i = (r * (F.cols + 1) + F.cols) * 3; sideF.push(F.positions.slice(i, i + 3)); }
  for (let r = 0; r < B.rows; r++) { const i = (r * (B.cols + 1) + B.cols) * 3; sideB.push(B.positions.slice(i, i + 3)); }
  // 每個前片外側縫點，到後片外側縫折線的最近距離要很小
  let worst = 0;
  for (const p of sideF) {
    let best = Infinity;
    for (const q of sideB) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    worst = Math.max(worst, best);
  }
  assert.ok(worst < 1.2, `side seam gap ${worst}`);
});
