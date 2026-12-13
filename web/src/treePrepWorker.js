// 背景整理上傳的樹（treePrep.js 要跑一兩秒，不卡住畫面）
import { prepareTree } from './treePrep.js';
import { useLang } from './i18n.js';

self.onmessage = e => {
  const { pos, uv, opts } = e.data;
  useLang(opts.lang);
  try {
    const r = prepareTree(pos, uv, { ...opts, onProgress: f => self.postMessage({ type: 'progress', f }) });
    self.postMessage({ type: 'done', meta: r.meta, bin: r.bin, report: r.report }, [r.bin]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err.message ?? err) });
  }
};
