// 在背景執行布料模擬，畫面不會卡住。每個畫面把質點位置傳回主執行緒。
import { draftTrousers, SIZE_CHART } from './pattern.js';
import { buildBody, bodyMesh } from './body.js';
import { buildClothModel } from './clothModel.js';
import { ClothSim } from './cloth.js';

let runId = 0;

// 口袋、扣子、雞眼等配件：版片座標 → 黏在哪個三角形上
function attachments(draft, model) {
  const front = draft.pieces.find(p => p.id === 'front');
  const back = draft.pieces.find(p => p.id === 'back');
  const { W, wb } = model.meta;
  const out = [];
  for (const s of ['L', 'R']) {
    // 側縫袋口：沿外側縫的一條線
    const sp = front.marks.sidePocket, line = [];
    const sideEdge = front.edges.find(e => e.name === 'side').pts;
    for (let i = 0; i <= 12; i++) {
      const y = sp.top[1] + (sp.bottom[1] - sp.top[1]) * i / 12;
      let x = sp.top[0];
      for (let k = 1; k < sideEdge.length; k++) {
        const a = sideEdge[k - 1], b = sideEdge[k];
        if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) { x = a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]); break; }
      }
      line.push(model.locate(`front-${s}`, x - 0.4, y));
    }
    out.push({ type: 'pocketLine', side: s, line });
    // 木頭鈕扣在前片；扣環從後片側縫拉過袋口扣住
    for (const b of front.marks.buttons) {
      out.push({ type: 'button', side: s, wood: !!b.wood, at: model.locate(`front-${s}`, ...b.at) });
      const lp = back.marks.loops[0].at;
      out.push({ type: 'loop', side: s, from: model.locate(`back-${s}`, lp[0] - 0.3, lp[1]), to: model.locate(`front-${s}`, ...b.at) });
    }
  }
  for (const x of [W / 2 - 2, W / 2 + 2]) out.push({ type: 'grommet', at: model.locate('waistband', x, wb + wb / 2) });
  return out;
}

self.onmessage = e => {
  const { size, options = {}, frames = 150 } = e.data;
  const id = ++runId;
  const draft = draftTrousers({ ...options, size });
  const body = buildBody(SIZE_CHART[size]);
  const model = buildClothModel(draft, body);
  const sim = new ClothSim(model, body);
  self.postMessage({
    type: 'model', id, size,
    render: model.render.map(r => ({ id: r.id, pieceId: r.pieceId, map: r.map, uvs: r.uvs, indices: r.indices })),
    body: bodyMesh(body), attach: attachments(draft, model),
    N: model.N, positions: sim.x, ropes: sim.ropes.map(r => r.x), lockAt: sim.o.lockAt, crotchY: body.crotchY,
  });
  let f = 0;
  const tick = () => {
    if (id !== runId) return;               // 已經換尺寸，停止這次模擬
    const t0 = performance.now();
    while (f < frames && performance.now() - t0 < 30) { sim.step(1 / 60); f++; }
    self.postMessage({ type: 'frame', id, frame: f, frames, positions: sim.x.slice(), ropes: sim.ropes.map(r => r.x.slice()) });
    if (f < frames) setTimeout(tick, 0);
    else self.postMessage({ type: 'done', id });
  };
  setTimeout(tick, 0);
};
