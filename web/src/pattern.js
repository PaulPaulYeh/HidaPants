// HidaPants 束口抽繩長褲版型生成器
// 單位：公分。座標系：x 向右，y 向下（與 SVG 相同），y = 0 為褲身上緣（接腰頭的縫線）。
// 每片版片由「有名稱的邊」依序繞一圈組成，之後縫合 3D 褲子時用邊的名稱配對。
//
// 版型結構參考 So Sew Easy 的 Track Pants（只參考結構與比例，公式與尺寸表為自行制定）：
// 前片 ×2、後片 ×2、腰頭 ×1（內穿鬆緊帶與抽繩，前中心兩個雞眼）、褲口反折包鬆緊帶束口。

// 中性尺寸表（人體淨尺寸，公分）。參考 Uniqlo、GU、Nike、Champion 等男女通用運動褲的尺寸範圍整理。
// 製圖時使用臀圍區間的上限，再加上鬆份，確保區間內的人都穿得下。
export const SIZE_CHART = {
  XS:  { height: [150, 158], waist: [60, 66],  hip: [84, 90],   rise: 25, inseam: 71 },
  S:   { height: [158, 165], waist: [66, 72],  hip: [90, 96],   rise: 26, inseam: 73 },
  M:   { height: [165, 172], waist: [72, 78],  hip: [96, 102],  rise: 27, inseam: 75 },
  L:   { height: [172, 178], waist: [78, 86],  hip: [102, 108], rise: 28, inseam: 77 },
  XL:  { height: [178, 184], waist: [86, 94],  hip: [108, 114], rise: 29, inseam: 79 },
  XXL: { height: [184, 190], waist: [94, 102], hip: [114, 120], rise: 30, inseam: 80 },
};
export const SIZES = Object.keys(SIZE_CHART);

export const DEFAULT_OPTIONS = {
  size: 'M',
  hipEase: 14,        // 臀圍鬆份（寬鬆運動褲）
  lengthAdjust: 0,    // 褲長增減（女生或想要九分褲可以用負值）
  waistbandHeight: 4.5, // 腰頭完成寬度（內穿 4 cm 鬆緊帶）
  blousing: 3,        // 褲口束起後的蓬鬆量
};

const SAMPLES = 24;

function cubic(p0, p1, p2, p3, n = SAMPLES) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

function line(a, b, n = 8) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return pts;
}

// 串接多段折線，去掉重複的接點
function chain(...segs) {
  const out = [];
  for (const s of segs) out.push(...(out.length ? s.slice(1) : s));
  return out;
}

export function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

// 一片褲身（前片或後片）。x = 0 是中心線（前中心或後中心）在臀圍高度的位置，
// 襠彎向 x 負方向伸出，外側縫在 x 正方向。
function draftLeg(d, o) {
  const { hipY, crotchDepth: CD, length: L } = d;
  const crotchY = CD + o.crotchDrop;
  const crease = (o.hipWidth - o.crotchExt) / 2;            // 褲中線（布紋方向）
  const kneeY = CD + (L - CD) * 0.45;
  const kneeHalf = (o.hemHalf + o.thighHalf) / 2;

  const cw = o.centerWaist;                                 // 中心線在上緣的點
  const sideWaist = [cw[0] + Math.sqrt(o.waistWidth ** 2 - cw[1] ** 2), 0];
  const hipSide = [o.hipWidth, hipY];
  const kneeSide = [crease + kneeHalf, kneeY];
  const hemSide = [crease + o.hemHalf, L];
  const hemIn = [crease - o.hemHalf, L];
  const kneeIn = [crease - kneeHalf, kneeY];
  const crotchPt = [-o.crotchExt, crotchY];
  const hipCenter = [0, hipY];

  const dx = hipCenter[0] - cw[0], dy = hipCenter[1] - cw[1];
  const dl = Math.hypot(dx, dy);
  const k = (crotchY - hipY) * 0.55;

  const waist = line(cw, sideWaist);
  const side = chain(
    cubic(sideWaist, [sideWaist[0] + (o.hipWidth - sideWaist[0]) * 0.8, hipY * 0.35], [o.hipWidth, hipY * 0.7], hipSide),
    cubic(hipSide, [o.hipWidth, CD], [kneeSide[0], kneeY - (kneeY - CD) * 0.45], kneeSide),
    line(kneeSide, hemSide),
  );
  const hem = line(hemSide, hemIn);
  const inseam = chain(
    line(hemIn, kneeIn),
    cubic(kneeIn, [kneeIn[0], kneeY - (kneeY - CD) * 0.5],
      [crotchPt[0] + (kneeIn[0] - crotchPt[0]) * 0.3, crotchY + (kneeY - CD) * 0.1], crotchPt),
  );
  const crotch = chain(
    cubic(crotchPt, [crotchPt[0] * 0.4, crotchY], [hipCenter[0] + (dx / dl) * k, hipCenter[1] + (dy / dl) * k], hipCenter),
    line(hipCenter, cw),
  );

  return {
    edges: [
      { name: 'waist', pts: waist },
      { name: 'side', pts: side },
      { name: 'hem', pts: hem },
      { name: 'inseam', pts: inseam },
      { name: 'crotch', pts: crotch },
    ],
    marks: {
      grain: [[crease, hipY], [crease, L - 8]],
      foldLines: [],
      lines: { hip: hipY, crotch: crotchY, knee: kneeY },
    },
    anchors: { crease, crotchPt, hipCenter, centerWaist: cw, sideWaist, hemIn, hemSide },
  };
}

export function draftTrousers(input = {}) {
  const opt = { ...DEFAULT_OPTIONS, ...input };
  const body = SIZE_CHART[opt.size];
  if (!body) throw new Error(`未知尺寸 ${opt.size}`);

  const G = body.hip[1] + opt.hipEase;              // 成品臀圍
  const wb = opt.waistbandHeight;
  const crotchDepth = body.rise + 3.5 - wb;          // 褲身上緣到股下線（運動褲股上留 3.5 cm 鬆份，褲襠不會頂到）
  const length = body.inseam + body.rise + opt.blousing + opt.lengthAdjust - wb;
  const d = { hipY: crotchDepth * 0.6, crotchDepth, length };

  const hemCirc = G * 0.36 + 2;                      // 褲口攤平的整圈長度（之後用鬆緊帶收到腳踝，約收到一半出頭）
  const front = draftLeg(d, {
    hipWidth: G / 4 - 1,
    crotchExt: G / 20,
    crotchDrop: 0,
    centerWaist: [0.5, 0],
    waistWidth: G / 4 - 2,
    hemHalf: hemCirc / 4 - 1,
    thighHalf: G / 8 + 1.5,          // 大腿要有 8 cm 以上的鬆份，布才不會繃在大腿上
  });

  // 後片：中心線上提 3 cm、外傾，讓臀部有活動量；股下線下移量用二分法解出，讓前後股下等長
  const backOpts = {
    hipWidth: G / 4 + 1,
    crotchExt: G / 9,
    centerWaist: [3, -4],
    waistWidth: G / 4 - 1,
    hemHalf: hemCirc / 4 + 1,
    thighHalf: G / 8 + 2.5,
  };
  const target = polylineLength(front.edges[3].pts);
  let lo = -2, hi = 5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const len = polylineLength(draftLeg(d, { ...backOpts, crotchDrop: mid }).edges[3].pts);
    if (len > target) lo = mid; else hi = mid;
  }
  const back = draftLeg(d, { ...backOpts, crotchDrop: (lo + hi) / 2 });

  const seam = (p, n) => polylineLength(p.edges.find(e => e.name === n).pts);
  const waistTotal = 2 * (seam(front, 'waist') + seam(back, 'waist'));

  // 腰頭：一整條長方形，對折。長度等於褲身上緣一圈，高度為完成寬度的兩倍。後中心接縫。
  const W = waistTotal, Hb = wb * 2;
  const waistband = {
    edges: [
      { name: 'wbSeam', pts: line([0, Hb], [W, Hb], 32) },   // 接褲身
      { name: 'wbEndR', pts: line([W, Hb], [W, 0]) },
      { name: 'wbTop', pts: line([W, 0], [0, 0], 32) },      // 與另一邊縫份一起接回褲身（對折後）
      { name: 'wbEndL', pts: line([0, 0], [0, Hb]) },
    ],
    marks: {
      grain: [[W * 0.03, Hb * 0.15], [W * 0.03, Hb * 0.85]],
      foldLines: [[[0, wb], [W, wb]]],
      // 前中心兩個雞眼（抽繩出口），在外側那一半
      grommets: [[W / 2 - 2, wb + wb / 2], [W / 2 + 2, wb + wb / 2]],
      lines: {},
    },
  };

  // ---- 口袋 ----
  // 側縫隱形袋：袋口開在外側縫上，從上緣往下 POCKET_TOP～POCKET_BOTTOM，袋口中間一顆扣子（扣子縫在後片，扣眼做在前片袋口邊）
  const POCKET_TOP = 3, POCKET_BOTTOM = 19;
  const sideX = (piece, y) => {
    const pts = piece.edges.find(e => e.name === 'side').pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) return a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
    }
    return pts[0][0];
  };
  for (const piece of [front, back]) {
    piece.marks.sidePocket = {
      top: [sideX(piece, POCKET_TOP), POCKET_TOP],
      bottom: [sideX(piece, POCKET_BOTTOM), POCKET_BOTTOM],
    };
  }
  // 扣子：木頭鈕扣縫在前片袋口旁（離外側縫 2 cm、袋口中間）；後片側縫夾一條布環，扣環繞過袋口扣住
  const midY = (POCKET_TOP + POCKET_BOTTOM) / 2;
  front.marks.buttons = [{ at: [sideX(front, midY) - 2, midY], use: 'sidePocket', wood: true }];
  back.marks.loops = [{ at: [sideX(back, midY), midY], use: 'sidePocket' }];

  const rect = (w, h, names) => {
    const [n0, n1, n2, n3] = names;
    return [
      { name: n0, pts: line([0, 0], [w, 0]) }, { name: n1, pts: line([w, 0], [w, h]) },
      { name: n2, pts: line([w, h], [0, h]) }, { name: n3, pts: line([0, h], [0, 0]) },
    ];
  };
  // 側袋布：沿外側縫接合的那一邊長度 = 袋口長 + 上下各 2 cm
  const bagSeam = POCKET_BOTTOM - POCKET_TOP + 4;
  const sideBag = {
    edges: [
      { name: 'bagSeam', pts: line([0, 0], [0, bagSeam]) },
      { name: 'bagEdge', pts: chain(cubic([0, bagSeam], [0, bagSeam + 9], [6, bagSeam + 12], [12, bagSeam + 11]),
        cubic([12, bagSeam + 11], [17, bagSeam + 10], [18, bagSeam], [17, 4])) },
      { name: 'bagTop', pts: line([17, 4], [0, 0]) },
    ],
    marks: { grain: [[8, 4], [8, bagSeam + 4]], foldLines: [], lines: {} },
  };
  // 扣環布條：寬 3 cm 對折兩次成 0.75 cm，長 7 cm
  const loopStrip = { edges: rect(3, 7, ['loopEnd', 'loopEdge', 'loopEnd2', 'loopEdge2']), marks: { grain: [[1.5, 1], [1.5, 6]], foldLines: [[[0.75, 0], [0.75, 7]], [[2.25, 0], [2.25, 7]]], lines: {} } };

  return {
    options: opt,
    body,
    dims: { garmentHip: G, crotchDepth, length, hemCirc, waistbandHeight: wb },
    pockets: { sideTop: POCKET_TOP, sideBottom: POCKET_BOTTOM },
    pieces: [
      { id: 'front', name: '前片', cut: 2, ...front },
      { id: 'back', name: '後片', cut: 2, ...back },
      { id: 'waistband', name: '腰頭', cut: 1, row: 1, ...waistband },
      { id: 'sideBag', name: '側袋布', cut: 4, row: 2, note: '內裡，印刷檔已含樹皮花紋', ...sideBag },
      { id: 'loop', name: '扣環', cut: 2, row: 2, note: '夾在後片側縫袋口中間', ...loopStrip },
    ],
    checks: {
      inseamFront: seam(front, 'inseam'), inseamBack: seam(back, 'inseam'),
      sideFront: seam(front, 'side'), sideBack: seam(back, 'side'),
      waistTotal,
      crotchTotal: 2 * (seam(front, 'crotch') + seam(back, 'crotch')),
      backCrotchDrop: (lo + hi) / 2,
      outseamTotal: seam(front, 'side') + wb,
    },
  };
}

// 版片外框（完成線），首尾不重複
export function outline(piece) {
  const pts = [];
  for (const e of piece.edges) pts.push(...e.pts.slice(0, -1));
  return pts;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
export const area = pts => Math.abs(signedArea(pts));

function intersect(a1, a2, b1, b2) {
  const d = (a2[0] - a1[0]) * (b2[1] - b1[1]) - (a2[1] - a1[1]) * (b2[0] - b1[0]);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((b1[0] - a1[0]) * (b2[1] - b1[1]) - (b1[1] - a1[1]) * (b2[0] - b1[0])) / d;
  return [a1[0] + t * (a2[0] - a1[0]), a1[1] + t * (a2[1] - a1[1])];
}

// 加縫份：每條邊可以有不同寬度，相鄰邊用延長線相交收角
export function seamAllowance(piece, widths = {}, fallback = 1) {
  const orient = Math.sign(signedArea(outline(piece)));
  const offEdges = piece.edges.map(e => {
    const w = widths[e.name] ?? fallback;
    const pts = e.pts;
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      // y 向下的座標系中，順時針（面積為正）時外側法線是 (ty, -tx)
      return [p[0] + orient * ty * w, p[1] - orient * tx * w];
    });
  });
  const out = [];
  for (let i = 0; i < offEdges.length; i++) {
    const cur = offEdges[i], nxt = offEdges[(i + 1) % offEdges.length];
    const n = cur.length;
    const corner = intersect(cur[n - 2], cur[n - 1], nxt[0], nxt[1]) ?? cur[n - 1];
    out.push(...cur.slice(1, -1), corner);
  }
  return out;
}
