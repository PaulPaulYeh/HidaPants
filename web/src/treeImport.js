// 上傳新的樹：讀檔（OBJ／GLB／GLTF，或整包 ZIP）→ 背景整理（treePrep.js）→ 存在這個瀏覽器裡（treeStore.js）。
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unzip } from './zip.js';
import { t } from './i18n.js';
import { listLocal, saveLocal, deleteLocal } from './treeStore.js';

// 「這個格式讀不了」的錯誤
const formatError = msg => Object.assign(new Error(msg), { code: 'format' });

const IMG = /\.(jpe?g|png|webp)$/i;
const AUX = /(norm|normal|occl|_ao\b|_ao_|rough|metal|spec|disp|height|bump|emiss|opacity|alpha|mask)/i;
const baseName = n => n.split(/[\\/]/).pop();
const lower = n => baseName(n).toLowerCase();
const MAX_TEX = 8192;

// 展開 ZIP（ZIP 裡還有 ZIP 也一起展開，例如 source/textured.zip）
export async function expandFiles(entries) {
  const out = [];
  for (const e of entries) {
    if (/\.zip$/i.test(e.name)) out.push(...await expandFiles(await unzip(e.blob)));
    else out.push(e);
  }
  return out;
}

function findFile(files, name) {
  const n = lower(decodeURIComponent(name));
  return files.find(f => lower(f.name) === n);
}
// 沒有材質檔時：最大的一張「不是法線／AO…」的圖
function guessTexture(files) {
  const imgs = files.filter(f => IMG.test(f.name) && !AUX.test(baseName(f.name)));
  return imgs.sort((a, b) => b.blob.size - a.blob.size)[0];
}

// ---- OBJ ----
function parseMtl(text) {
  const maps = {};
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(\S+)\s+(.*)$/);
    if (!m) continue;
    if (m[1] === 'newmtl') cur = m[2].trim();
    else if (m[1] === 'map_Kd' && cur) maps[cur] = m[2].trim().split(/\s+/).pop();
  }
  return maps;
}

async function loadObj(files, obj) {
  const maps = {};
  for (const f of files.filter(f => /\.mtl$/i.test(f.name))) Object.assign(maps, parseMtl(await f.blob.text()));
  const group = new OBJLoader().parse(await obj.blob.text());
  const fallback = guessTexture(files);
  const parts = [];
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
    const ranges = g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const r of ranges) {
      const name = mats[r.materialIndex ?? 0]?.name;
      const file = (maps[name] && findFile(files, maps[name])) || fallback;
      parts.push({ geo: g, start: r.start, count: r.count, matrix: o.matrixWorld, flipV: false, key: file?.name ?? null, src: file?.blob ?? null });
    }
  });
  return parts;
}

// ---- GLB / GLTF ----
async function loadGltf(files, f) {
  const urls = [];
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => {
    if (/^(data|blob):/.test(url)) return url;
    const hit = findFile(files, url);
    if (!hit) return url;
    const u = URL.createObjectURL(hit.blob); urls.push(u); return u;
  });
  const loader = new GLTFLoader(manager);
  const data = /\.glb$/i.test(f.name) ? await f.blob.arrayBuffer() : await f.blob.text();
  let gltf;
  try {
    gltf = await new Promise((ok, err) => loader.parse(data, '', ok, err));
  } catch (e) {
    const msg = String(e?.message ?? e);
    throw formatError(/draco|meshopt/i.test(msg) ? t('這個 glTF 用了 Draco／Meshopt 壓縮，目前不支援；請改用 OBJ 或原始檔下載') : t('讀不了 glTF：{msg}', { msg }));
  } finally { urls.forEach(u => URL.revokeObjectURL(u)); }
  const parts = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const img = o.material?.map?.image ?? null;
    parts.push({ geo: g, start: 0, count: g.attributes.position.count, matrix: o.matrixWorld, flipV: true, key: img, src: img });
  });
  return parts;
}

// 各部分 → 一份三角形湯；有好幾張貼圖就拼成一張（格子排列），貼圖座標跟著換
async function mergeParts(parts, warnings) {
  const textured = parts.filter(p => p.src && p.geo.attributes.uv);
  if (!textured.length) throw formatError(t('這個模型沒有貼圖（或沒有貼圖座標），沒辦法取樹皮花紋'));
  if (textured.length < parts.length) warnings.push(t('{n} 個沒有貼圖的部分已略過', { n: parts.length - textured.length }));
  const keys = [...new Set(textured.map(p => p.key))];
  const bitmaps = new Map();
  for (const k of keys) {
    const src = textured.find(p => p.key === k).src;
    bitmaps.set(k, src instanceof Blob ? await createImageBitmap(src) : src);
  }
  const cols = Math.ceil(Math.sqrt(keys.length)), rows = Math.ceil(keys.length / cols);
  const maxDim = Math.max(...[...bitmaps.values()].map(b => Math.max(b.width, b.height)));
  const cell = Math.min(maxDim, Math.floor(MAX_TEX / cols));

  let n = 0;
  for (const p of textured) n += p.count / 3;
  const pos = new Float32Array(n * 9), uv = new Float32Array(n * 6);
  const v = new THREE.Vector3();
  let t = 0;
  for (const p of textured) {
    const P = p.geo.attributes.position, U = p.geo.attributes.uv;
    const k = keys.indexOf(p.key), col = k % cols, row = Math.floor(k / cols);
    for (let i = p.start; i < p.start + p.count; i++, t++) {
      v.fromBufferAttribute(P, i).applyMatrix4(p.matrix);
      pos[3 * t] = v.x; pos[3 * t + 1] = v.y; pos[3 * t + 2] = v.z;
      let a = U.getX(i), b = U.getY(i);
      if (p.flipV) b = 1 - b;                  // glTF 的 v 向下，換成 OBJ 的 v 向上
      if (keys.length > 1) {
        a = (col + Math.min(1, Math.max(0, a))) / cols;
        b = 1 - (row + 1 - Math.min(1, Math.max(0, b))) / rows;
      }
      uv[2 * t] = a; uv[2 * t + 1] = b;
    }
  }

  // 貼圖：只有一張 JPG 原檔就直接用（不重新壓縮），其他情況畫到畫布上存成 JPG
  let blob, w, h;
  const only = keys.length === 1 ? textured[0].src : null;
  if (only instanceof Blob && /jpe?g/i.test(only.type || textured[0].key)) {
    blob = only; w = bitmaps.get(keys[0]).width; h = bitmaps.get(keys[0]).height;
  } else {
    w = keys.length === 1 ? bitmaps.get(keys[0]).width : cell * cols;
    h = keys.length === 1 ? bitmaps.get(keys[0]).height : cell * rows;
    const scale = Math.min(1, MAX_TEX / Math.max(w, h));
    w = Math.round(w * scale); h = Math.round(h * scale);
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    keys.forEach((k, i) => {
      const cw = w / cols, ch = h / rows;
      g.drawImage(bitmaps.get(k), (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
    });
    blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    if (keys.length > 1) warnings.push(t('{n} 張貼圖已拼成一張（{w} × {h} px）', { n: keys.length, w, h }));
  }
  return { pos, uv, texture: { blob, w, h } };
}

// 讀掃描檔：回傳 { pos, uv, texture, source, warnings }
export async function loadScan(entries) {
  const files = await expandFiles(entries);
  const warnings = [];
  const mesh = (ext) => files.filter(f => ext.test(f.name)).sort((a, b) => b.blob.size - a.blob.size)[0];
  const obj = mesh(/\.obj$/i), glb = mesh(/\.(glb|gltf)$/i);
  if (!obj && !glb) throw formatError(t('找不到 3D 模型（.obj、.glb 或 .gltf）'));
  const parts = obj ? await loadObj(files, obj) : await loadGltf(files, glb);
  const merged = await mergeParts(parts, warnings);
  return { ...merged, source: baseName((obj ?? glb).name), warnings };
}

// 背景整理（Web Worker 跑 treePrep.js）
export function prepareInWorker(scan, opts, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./treePrepWorker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.f);
      else { w.terminate(); m.type === 'done' ? resolve(m) : reject(new Error(m.message)); }
    };
    w.onerror = e => { w.terminate(); reject(new Error(e.message)); };
    const pos = scan.pos.slice(), uv = scan.uv.slice();
    w.postMessage({ pos, uv, opts: { ...opts, texW: scan.texture.w, texH: scan.texture.h } }, [pos.buffer, uv.buffer]);
  });
}

// ---- 樹的清單與存檔 ----
export async function listTrees(base) {
  const out = [];
  try {
    const m = await fetch(`${base}tree/tree.json`).then(r => (r.ok ? r.json() : null));
    if (m) out.push({ id: 'default', dir: 'tree/', name: m.name || 'ブナ（山毛櫸）二又', names: m.names, meta: m, builtin: true });
  } catch { /* 沒有預設的樹 */ }
  // 預選的木頭（tools/clean_scan.py + build_preset.mjs 整理好的）
  try {
    const idx = await fetch(`${base}presets/index.json`).then(r => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : []));
    const metas = await Promise.all(idx.map(e => fetch(`${base}presets/${e.id}/tree.json`).then(r => (r.ok ? r.json() : null)).catch(() => null)));
    idx.forEach((e, k) => { if (metas[k]) out.push({ id: `preset-${e.id}`, dir: `presets/${e.id}/`, name: e.name, names: e.names, meta: metas[k], builtin: true }); });
  } catch { /* 沒有預選木頭 */ }
  try {
    for (const x of await listLocal()) out.push({ id: x.id, dir: x.dir, name: x.meta.name || x.id, meta: x.meta, builtin: false });
  } catch { /* 瀏覽器不能用 IndexedDB（例如無痕模式的某些設定） */ }
  return out;
}

export async function saveTree(base, meta, bin, barkBlob) {
  const id = `t${Date.now().toString(36)}`;
  try {
    await saveLocal(id, { 'bark.jpg': barkBlob, 'tree.bin': bin, 'tree.json': JSON.stringify(meta) });
  } catch (e) {
    throw new Error(t('存檔失敗（{file}）', { file: String(e?.message ?? e) }));
  }
  return id;
}

export async function deleteTree(base, id) {
  try { await deleteLocal(id); } catch { throw new Error(t('刪除失敗')); }
}
