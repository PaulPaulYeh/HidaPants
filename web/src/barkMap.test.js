import test from 'node:test';
import assert from 'node:assert/strict';
import { Skeleton, TreeSurface, makeBarkMapper, hitTree } from './barkMap.js';
import { draftTrousers } from './pattern.js';
import { buildPants3D } from './pants3d.js';

// 測試用的樹：三個圓柱（樹幹往上、兩根枝幹往下），貼圖座標 u = 角度、v = 高度
function cylinder(tris, uvs, cx, cz, r, y0, y1, n = 32, m = 20) {
  const P = (k, j) => { const a = (k / n) * 2 * Math.PI, y = y0 + ((y1 - y0) * j) / m; return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)]; };
  const U = (k, j) => [k / n, (j / m) * 0.3 + (y0 + 80) / 200];
  for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) {
    for (const [a, b, c] of [[[k, j], [k + 1, j], [k + 1, j + 1]], [[k, j], [k + 1, j + 1], [k, j + 1]]]) {
      tris.push(...P(...a), ...P(...b), ...P(...c));
      uvs.push(...U(...a), ...U(...b), ...U(...c));
    }
  }
}
function toyTree() {
  const tris = [], uvs = [];
  cylinder(tris, uvs, 0, 0, 13, 0, 28);
  cylinder(tris, uvs, 9, 0, 9, -66, 0);
  cylinder(tris, uvs, -9, 0, 7, -62, 0);
  const pos = new Float32Array(tris), uv = new Float32Array(uvs);
  const levels = [];
  for (let y = -66; y <= 28; y++) {
    levels.push({
      y,
      all: y >= 0 ? [0, 0, 13] : [0, 0, 14],
      L: y >= -66 && y < 0 ? [9, 0, 9] : [6, 0, 9],
      R: y >= -62 && y < 0 ? [-9, 0, 7] : [-6, 0, 8],
    });
  }
  return { pos, uv, skeleton: new Skeleton(levels), trunkTop: 28, legEnd: { L: -65, R: -61 }, meta: { pxPerCm: 28 }, surface: new TreeSurface(pos, uv) };
}

test('骨架內插：中間高度取兩層之間的值', () => {
  const s = new Skeleton([{ y: 0, all: [0, 0, 10], L: null, R: null }, { y: 1, all: [2, 0, 12], L: null, R: null }], 0);
  assert.deepEqual(s.at('all', 0.5), [1, 0, 11]);
  assert.deepEqual(s.at('all', 5), [2, 0, 12]);       // 超出範圍取端點
});

test('最近點與射線：圓柱外的點投到正確的表面', () => {
  const tree = toyTree();
  const c = tree.surface.closest(20, 10, 0);
  assert.ok(Math.abs(c.d - 7) < 0.3, `距離 ${c.d}`);
  const r = tree.surface.raycast(0, 10, 0, 1, 0, 0);
  assert.ok(r && Math.abs(r.d - 13) < 0.3, `射線距離 ${r?.d}`);
  const h = hitTree(tree, [16, 10, 0, 0, 0]);
  const [u] = tree.surface.uvAt(h);
  assert.ok(u < 0.05 || u > 0.95, `正 X 方向應該是角度 0，u=${u}`);
});

test('褲子 → 樹：腰頭上緣對樹幹末端、胯下對分岔、褲口對枝幹末端，左右腳各接一根枝幹', () => {
  const tree = toyTree();
  const draft = draftTrousers({ size: 'M' });
  const pants = buildPants3D(draft, { gather: false });
  const map = makeBarkMapper(tree, pants, draft);
  const top = pants.length + draft.dims.waistbandHeight, crotch = pants.length - pants.crotchY;
  assert.ok(Math.abs(map(0, top, 10, 1)[1] - 28) < 1e-6);
  assert.ok(Math.abs(map(10, crotch, 0, 1)[1]) < 1e-6);
  assert.ok(Math.abs(map(10, 0, 0, 1)[1] - -65) < 1e-6);
  assert.ok(Math.abs(map(-10, 0, 0, -1)[1] - -61) < 1e-6);
  // 左腳的點落在粗枝（+X）附近，右腳在細枝（−X）附近
  const pl = pants.mapPoint(true, 1, 15, 60), pr = pants.mapPoint(true, -1, 15, 60);
  assert.ok(map(...pl, 1)[0] > 2, '左腳 → +X 枝幹');
  assert.ok(map(...pr, -1)[0] < -2, '右腳 → −X 枝幹');
  // 換腳：左腳改接細枝
  const swapped = makeBarkMapper(tree, pants, draft, { swapLegs: true });
  assert.ok(Math.abs(swapped(10, 0, 0, 1)[1] - -61) < 1e-6);
});
