// 串流式 JPEG 編碼器（baseline、4:4:4、檔頭寫入 dpi）。
// 印刷檔很大（152 cm × 2 m 以上、150 dpi ≈ 1 億像素），瀏覽器一次放不下整張圖，
// 所以一次只送幾列進來，編碼完就丟掉，只留下壓縮後的資料。

const ZIGZAG = [0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53,
  10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63];
const YQT = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const CQT = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  ...new Array(32).fill(99)];
const AASF = [1.0, 1.387039845, 1.306562965, 1.175875602, 1.0, 0.785694958, 0.5411961, 0.275899379];

// 霍夫曼表：每種碼長有幾個符號（JPEG 標準建議的分佈），符號依常見程度排列；檔頭會寫入同一張表，所以一定解得回來
const DC_COUNTS_Y = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_COUNTS_C = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const AC_COUNTS_Y = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_COUNTS_C = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_FIRST_Y = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32,
  0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72];
const AC_FIRST_C = [0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81,
  0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1];
function acSymbols(first) {
  const all = [0x00, 0xf0];
  for (let run = 0; run < 16; run++) for (let size = 1; size <= 10; size++) all.push((run << 4) | size);
  return [...first, ...all.filter(s => !first.includes(s))];
}
const DC_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function buildTable(counts, values) {
  const table = new Map();
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < counts[len - 1]; i++) table.set(values[k++], [code++, len]);
    code <<= 1;
  }
  return table;
}

export class JpegStream {
  constructor(width, height, { quality = 92, dpi = 150 } = {}) {
    this.w = width; this.h = height;
    const sf = quality < 50 ? Math.floor(5000 / quality) : Math.floor(200 - quality * 2);
    const scale = q => Math.min(255, Math.max(1, Math.floor((q * sf + 50) / 100)));
    this.qY = YQT.map(scale); this.qC = CQT.map(scale);
    const fd = q => q.map((v, k) => 1 / (v * AASF[k >> 3] * AASF[k & 7] * 8));
    this.fdY = fd(this.qY); this.fdC = fd(this.qC);
    this.acValuesY = acSymbols(AC_FIRST_Y); this.acValuesC = acSymbols(AC_FIRST_C);
    this.dcY = buildTable(DC_COUNTS_Y, DC_VALUES); this.dcC = buildTable(DC_COUNTS_C, DC_VALUES);
    this.acY = buildTable(AC_COUNTS_Y, this.acValuesY); this.acC = buildTable(AC_COUNTS_C, this.acValuesC);

    this.chunks = []; this.buf = new Uint8Array(1 << 20); this.len = 0;
    this.bitBuf = 0; this.bitCnt = 0;
    this.prevDC = [0, 0, 0];
    this.rows = new Uint8Array(width * 8 * 3); this.rowFill = 0; this.rowsDone = 0;
    this.du = new Float32Array(64); this.q = new Int32Array(64); this.zz = new Int32Array(64);
    this.Y = new Float32Array(64); this.U = new Float32Array(64); this.V = new Float32Array(64);
    this.header(dpi);
  }

  byte(b) {
    if (this.len === this.buf.length) { this.chunks.push(this.buf); this.buf = new Uint8Array(1 << 20); this.len = 0; }
    this.buf[this.len++] = b;
  }
  word(w) { this.byte((w >> 8) & 255); this.byte(w & 255); }

  header(dpi) {
    this.word(0xffd8);
    // JFIF：密度單位 1 = dpi
    this.word(0xffe0); this.word(16); for (const c of 'JFIF') this.byte(c.charCodeAt(0)); this.byte(0);
    this.byte(1); this.byte(1); this.byte(1); this.word(dpi); this.word(dpi); this.byte(0); this.byte(0);
    // 量化表（以之字形順序寫入）
    this.word(0xffdb); this.word(132);
    for (const [id, q] of [[0, this.qY], [1, this.qC]]) {
      this.byte(id);
      const zz = new Array(64);
      for (let i = 0; i < 64; i++) zz[ZIGZAG[i]] = q[i];
      zz.forEach(v => this.byte(v));
    }
    // 影像尺寸與色彩通道（三個通道都不縮小取樣 → 4:4:4，印刷顏色邊緣較乾淨）
    this.word(0xffc0); this.word(17); this.byte(8); this.word(this.h); this.word(this.w); this.byte(3);
    for (const [id, t] of [[1, 0], [2, 1], [3, 1]]) { this.byte(id); this.byte(0x11); this.byte(t); }
    // 霍夫曼表
    this.word(0xffc4); this.word(2 + 4 * 17 + 12 * 2 + 162 * 2);
    for (const [cls, counts, values] of [[0x00, DC_COUNTS_Y, DC_VALUES], [0x10, AC_COUNTS_Y, this.acValuesY], [0x01, DC_COUNTS_C, DC_VALUES], [0x11, AC_COUNTS_C, this.acValuesC]]) {
      this.byte(cls); counts.forEach(c => this.byte(c)); values.forEach(v => this.byte(v));
    }
    this.word(0xffda); this.word(12); this.byte(3);
    for (const [id, t] of [[1, 0x00], [2, 0x11], [3, 0x11]]) { this.byte(id); this.byte(t); }
    this.byte(0); this.byte(63); this.byte(0);
  }

  bits(code, len) {
    this.bitBuf = (this.bitBuf << len) | code;
    this.bitCnt += len;
    while (this.bitCnt >= 8) {
      const b = (this.bitBuf >> (this.bitCnt - 8)) & 255;
      this.byte(b);
      if (b === 255) this.byte(0);
      this.bitCnt -= 8;
    }
    this.bitBuf &= (1 << this.bitCnt) - 1;
  }

  // 送入幾列 RGB（每列 width*3 個位元組）
  writeRows(rgb, nRows) {
    const rowBytes = this.w * 3;
    for (let r = 0; r < nRows; r++) {
      this.rows.set(rgb.subarray(r * rowBytes, (r + 1) * rowBytes), this.rowFill * rowBytes);
      if (++this.rowFill === 8) this.encodeStripe(8);
    }
  }

  encodeStripe(valid) {
    const w = this.w, R = this.rows;
    for (let bx = 0; bx < w; bx += 8) {
      for (let y = 0; y < 8; y++) {
        const ry = Math.min(y, valid - 1);
        for (let x = 0; x < 8; x++) {
          const px = Math.min(bx + x, w - 1), k = (ry * w + px) * 3;
          const r = R[k], g = R[k + 1], b = R[k + 2], i = y * 8 + x;
          this.Y[i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          this.U[i] = -0.16874 * r - 0.33126 * g + 0.5 * b;
          this.V[i] = 0.5 * r - 0.41869 * g - 0.08131 * b;
        }
      }
      this.block(this.Y, this.fdY, 0, this.dcY, this.acY);
      this.block(this.U, this.fdC, 1, this.dcC, this.acC);
      this.block(this.V, this.fdC, 2, this.dcC, this.acC);
    }
    this.rowsDone += valid;
    this.rowFill = 0;
  }

  block(src, fdtbl, comp, dcT, acT) {
    const d = this.du;
    d.set(src);
    // AAN 快速 DCT：先列後行
    for (let pass = 0; pass < 2; pass++) {
      const step = pass === 0 ? 1 : 8, stride = pass === 0 ? 8 : 1;
      for (let i = 0; i < 8; i++) {
        const o = i * stride;
        const d0 = d[o], d1 = d[o + step], d2 = d[o + 2 * step], d3 = d[o + 3 * step], d4 = d[o + 4 * step], d5 = d[o + 5 * step], d6 = d[o + 6 * step], d7 = d[o + 7 * step];
        const t0 = d0 + d7, t7 = d0 - d7, t1 = d1 + d6, t6 = d1 - d6, t2 = d2 + d5, t5 = d2 - d5, t3 = d3 + d4, t4 = d3 - d4;
        let t10 = t0 + t3; const t13 = t0 - t3; let t11 = t1 + t2; let t12 = t1 - t2;
        d[o] = t10 + t11; d[o + 4 * step] = t10 - t11;
        const z1 = (t12 + t13) * 0.707106781;
        d[o + 2 * step] = t13 + z1; d[o + 6 * step] = t13 - z1;
        t10 = t4 + t5; t11 = t5 + t6; t12 = t6 + t7;
        const z5 = (t10 - t12) * 0.382683433, z2 = 0.5411961 * t10 + z5, z4 = 1.306562965 * t12 + z5, z3 = t11 * 0.707106781;
        const z11 = t7 + z3, z13 = t7 - z3;
        d[o + 5 * step] = z13 + z2; d[o + 3 * step] = z13 - z2; d[o + step] = z11 + z4; d[o + 7 * step] = z11 - z4;
      }
    }
    const zz = this.zz;
    for (let i = 0; i < 64; i++) { const v = d[i] * fdtbl[i]; zz[ZIGZAG[i]] = v > 0 ? (v + 0.5) | 0 : (v - 0.5) | 0; }
    // DC：與上一塊的差值
    const diff = zz[0] - this.prevDC[comp];
    this.prevDC[comp] = zz[0];
    this.coef(diff, dcT, 0);
    // AC：連續零的個數＋數值
    let end = 63;
    while (end > 0 && zz[end] === 0) end--;
    if (end === 0) { const [c, l] = acT.get(0x00); this.bits(c, l); return; }
    for (let i = 1; i <= end;) {
      let run = 0;
      while (zz[i] === 0) { run++; i++; }
      while (run >= 16) { const [c, l] = acT.get(0xf0); this.bits(c, l); run -= 16; }
      this.coef(zz[i], acT, run << 4);
      i++;
    }
    if (end !== 63) { const [c, l] = acT.get(0x00); this.bits(c, l); }
  }

  coef(v, table, prefix) {
    const a = Math.abs(v);
    let n = 0;
    while (a >> n) n++;
    const [c, l] = table.get(prefix | n);
    this.bits(c, l);
    if (n) this.bits(v > 0 ? v : v + (1 << n) - 1, n);
  }

  // 結束：補齊最後不滿 8 列的部分，回傳 Uint8Array 陣列（可直接做成 Blob）
  finish() {
    if (this.rowFill > 0) this.encodeStripe(this.rowFill);
    if (this.bitCnt > 0) this.bits((1 << (8 - this.bitCnt)) - 1, 8 - this.bitCnt);
    this.word(0xffd9);
    this.chunks.push(this.buf.subarray(0, this.len));
    return this.chunks;
  }
}
