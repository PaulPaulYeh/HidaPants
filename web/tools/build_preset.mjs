// 把 clean_scan.py 整理好的樹轉成網頁的「預選木頭」：public/presets/<id>/（tree.json、tree.bin、bark.jpg），並更新 public/presets/index.json。
//
// 用法（在 web/ 底下）：
//   node tools/build_preset.mjs <clean_scan 的輸出資料夾> <id> <顯示名稱> [--author 作者] [--license 授權] [--url 網址] [--axis +y] [--unit m] [--order 1]
//
// 分析用的是網頁上傳時同一套程式（src/treePrep.js）。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { prepareTree } from '../src/treePrep.js';
import { useLang } from '../src/i18n.js';
useLang('zh');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(`--${k}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const author = opt('author'), license = opt('license'), url = opt('url'), axis = opt('axis') ?? 'auto', unit = opt('unit') ?? 'auto', order = +(opt('order') ?? 99);
const [src, id, name] = args;
if (!src || !/^[a-z0-9-]+$/.test(id ?? '') || !name) {
  console.error('用法：node tools/build_preset.mjs <資料夾> <id（小寫英數）> <顯示名稱> [--author ..] [--license ..] [--url ..]');
  process.exit(1);
}

// JPEG 的寬高（讀 SOF 標頭）
function jpegSize(buf) {
  let p = 2;
  while (p < buf.length) {
    const marker = buf[p + 1], len = buf.readUInt16BE(p + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7) };
    p += 2 + len;
  }
  throw new Error('讀不到 JPEG 大小');
}

const t0 = performance.now();
const group = new OBJLoader().parse(readFileSync(path.join(src, 'clean.obj'), 'utf8'));
const geo = group.children[0].geometry;
const bark = readFileSync(path.join(src, 'bark.jpg'));
const { w, h } = jpegSize(bark);
const { meta, bin, report } = prepareTree(Float32Array.from(geo.attributes.position.array), Float32Array.from(geo.attributes.uv.array),
  { texW: w, texH: h, axis, unit, name, source: path.basename(src) });
if (author || license || url) meta.credit = { author, license, url, site: url?.includes('sketchfab') ? 'Sketchfab' : undefined };
meta.prep.by = 'clean_scan';

const out = path.join(ROOT, 'public', 'presets', id);
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'tree.json'), JSON.stringify(meta));
writeFileSync(path.join(out, 'tree.bin'), Buffer.from(bin));
copyFileSync(path.join(src, 'bark.jpg'), path.join(out, 'bark.jpg'));

const idxPath = path.join(ROOT, 'public', 'presets', 'index.json');
const idx = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : [];
const entry = { ...(idx.find(e => e.id === id) ?? {}), id, name, order };   // 保留各語言名稱（names）
const k = idx.findIndex(e => e.id === id);
if (k >= 0) idx[k] = entry; else idx.push(entry);
idx.sort((a, b) => a.order - b.order);
writeFileSync(idxPath, JSON.stringify(idx, null, 2));

const f = v => v.toFixed(1);
console.log(`${id}「${name}」 ${((performance.now() - t0) / 1000).toFixed(1)} 秒`);
console.log(`  方向 ${report.axis}，單位 ${report.unit}，地面 ${report.ground ? '有' : '無'}，大小 ${report.size.map(v => v.toFixed(0)).join(' × ')} cm`);
console.log(`  樹幹 ${f(meta.trunkTop)} cm，粗枝 ${f(-meta.legEnd.L)} cm，細枝 ${f(-meta.legEnd.R)} cm，半徑 粗 ${f(report.branchRadius.thick)} 細 ${f(report.branchRadius.thin)}`);
console.log(`  貼圖 ${w}×${h}，${meta.pxPerCm} px/cm（${Math.round(meta.pxPerCm * 2.54)} dpi），三角形 ${report.kept} / ${report.total}`);
if (report.warnings.length) console.log('  注意：' + report.warnings.join('；'));
