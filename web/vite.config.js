// 網站是純靜態網頁：所有運算都在瀏覽器裡，上傳的樹存在瀏覽器的 IndexedDB（src/treeStore.js）。
// BASE_PATH：放在子路徑時用，例如 GitHub Pages 的 /HidaPants/（.github/workflows/pages.yml 會設定）
import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.BASE_PATH || '/',
});
