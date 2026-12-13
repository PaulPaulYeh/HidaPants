// 讀 ZIP（Polycam、Sketchfab 下載的壓縮檔）：只用瀏覽器內建的 DecompressionStream，不用額外套件。
// 支援「不壓縮」與 deflate 兩種；用中央目錄的大小資訊，所以有 data descriptor 的檔也能讀。

import { t } from './i18n.js';

const td = new TextDecoder();

export async function unzip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // 找中央目錄結尾（EOCD）
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(t('不是 ZIP 檔'));
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error(t('ZIP 目錄損壞'));
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nameBytes = buf.subarray(p + 46, p + 46 + nlen);
    const name = (flags & 0x800) ? td.decode(nameBytes) : decodeLegacy(nameBytes);
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const lnlen = dv.getUint16(local + 26, true), lxlen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnlen + lxlen;
    const data = buf.subarray(start, start + csize);
    out.push({ name, method, data });
  }
  return Promise.all(out.map(async ({ name, method, data }) => {
    if (method === 0) return { name, blob: new Blob([data]) };
    if (method !== 8) throw new Error(t('ZIP 裡的 {name} 用了不支援的壓縮方式', { name }));
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return { name, blob: await new Response(stream).blob() };
  }));
}

// 舊式 ZIP 檔名（非 UTF-8）：多半是 ASCII，其他字元就盡量解
function decodeLegacy(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return String.fromCharCode(...bytes); }
}
