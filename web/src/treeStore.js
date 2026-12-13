// 使用者自己上傳的樹：存在這個瀏覽器的 IndexedDB（網站是靜態網頁，沒有伺服器可以存檔）。
// 目錄名稱用 local/<id>/，其他程式一律透過 treeFetch() 讀檔，不用管檔案在網站上還是在瀏覽器裡。
// 主執行緒與 Web Worker 都可以用。

const DB = 'hidapants', STORE = 'files', LOCAL = 'local/';
let dbp = null;

function db() {
  return (dbp ??= new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  }));
}

function tx(mode, fn) {
  return db().then(d => new Promise((ok, fail) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => ok(out?.result ?? out);
    t.onerror = () => fail(t.error);
    t.onabort = () => fail(t.error);
  }));
}

export const isLocal = dir => dir.startsWith(LOCAL);

// 讀一個檔：回傳 Response（跟 fetch 一樣用 .json() / .arrayBuffer() / .blob()）
export async function treeFetch(base, dir, file) {
  if (!isLocal(dir)) return fetch(`${base}${dir}${file}`);
  const v = await tx('readonly', s => s.get(dir + file));
  return v == null ? new Response(null, { status: 404 }) : new Response(v);
}

// 列出瀏覽器裡的樹：[{ id, dir, meta }]
export async function listLocal() {
  const keys = await tx('readonly', s => s.getAllKeys());
  const ids = keys.filter(k => k.startsWith(LOCAL) && k.endsWith('/tree.json')).map(k => k.slice(LOCAL.length, -'/tree.json'.length));
  const out = [];
  for (const id of ids) {
    const dir = `${LOCAL}${id}/`;
    const meta = await treeFetch('', dir, 'tree.json').then(r => r.json()).catch(() => null);
    if (meta) out.push({ id, dir, meta });
  }
  return out;
}

// files：{ 'tree.json': string, 'tree.bin': ArrayBuffer, 'bark.jpg': Blob }。tree.json 最後寫，清單只列出完整的樹
export async function saveLocal(id, files) {
  const dir = `${LOCAL}${id}/`;
  const names = Object.keys(files).sort((a, b) => (a === 'tree.json') - (b === 'tree.json'));
  await tx('readwrite', s => { for (const n of names) s.put(files[n], dir + n); });
}

export async function deleteLocal(id) {
  const dir = `${LOCAL}${id}/`;
  await tx('readwrite', s => s.delete(IDBKeyRange.bound(dir, dir + '￿')));
}
