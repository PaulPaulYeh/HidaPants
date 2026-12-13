import test from 'node:test';
import assert from 'node:assert/strict';
import { draftTrousers, outline, area, seamAllowance, SIZES } from './pattern.js';

test('六個尺寸', () => assert.deepEqual(SIZES, ['XS', 'S', 'M', 'L', 'XL', 'XXL']));

for (const size of SIZES) {
  test(`${size}：邊首尾相接、前後縫邊等長`, () => {
    const draft = draftTrousers({ size });
    for (const p of draft.pieces) {
      for (let i = 0; i < p.edges.length; i++) {
        const a = p.edges[i].pts.at(-1), b = p.edges[(i + 1) % p.edges.length].pts[0];
        assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6, `${p.id} ${p.edges[i].name}`);
      }
      assert.ok(area(seamAllowance(p, { hem: 3.5 })) > area(outline(p)));
    }
    const c = draft.checks;
    assert.ok(Math.abs(c.inseamFront - c.inseamBack) < 0.05);
    assert.ok(Math.abs(c.sideFront - c.sideBack) < 1, `side ${c.sideFront} vs ${c.sideBack}`);
    // 腰頭一圈要能套過臀部（穿脫用），鬆緊帶再收到腰圍
    assert.ok(c.waistTotal >= draft.body.hip[1], `waistband ${c.waistTotal}`);
  });
}

test('尺寸越大，臀圍與褲長都遞增', () => {
  const d = SIZES.map(size => draftTrousers({ size }));
  for (let i = 1; i < d.length; i++) {
    assert.ok(d[i].dims.garmentHip > d[i - 1].dims.garmentHip);
    assert.ok(d[i].checks.outseamTotal > d[i - 1].checks.outseamTotal);
  }
});
