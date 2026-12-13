// 把版型畫成 SVG。viewBox 以公分為單位，width/height 標 cm，列印時是 1:1。
import { outline, seamAllowance } from './pattern.js';

const GAP = 10;    // 版片間距
const MARGIN = 5;

const f = n => n.toFixed(2);
const path = (pts, close = true) =>
  'M' + pts.map(p => `${f(p[0])},${f(p[1])}`).join('L') + (close ? 'Z' : '');

function bounds(ptsList) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pts of ptsList) for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

// 版片排列：第一排是前片與後片（後片左右翻轉，兩片的外側縫相對），腰頭放在下一排
export function layoutPieces(draft, allowance) {
  const placed = [];
  let y = MARGIN, rowBottom = 0;
  const rows = {};
  draft.pieces.forEach(p => (rows[p.row ?? 0] ??= []).push(p));
  for (const key of Object.keys(rows).sort()) {
    let cursor = MARGIN;
    const items = rows[key].map(piece => {
      const mirror = piece.id === 'back';
      const map = p => [mirror ? -p[0] : p[0], p[1]];
      return { piece, map, cut: seamAllowance(piece, allowance).map(map) };
    });
    const dy = y - bounds(items.map(i => i.cut)).y0;   // 同一排共用同一條上緣
    for (const { piece, map, cut } of items) {
      const b = bounds([cut]);
      const dx = cursor - b.x0;
      const T = p => { const q = map(p); return [q[0] + dx, q[1] + dy]; };
      placed.push({ piece, T, cut: cut.map(p => [p[0] + dx, p[1] + dy]) });
      cursor += b.x1 - b.x0 + GAP;
      rowBottom = Math.max(rowBottom, b.y1 + dy);
    }
    y = rowBottom + GAP;
  }
  const all = bounds(placed.map(p => p.cut));
  return { placed, width: all.x1 + MARGIN, height: all.y1 + MARGIN };
}

// tr：翻譯函式（網頁傳 i18n 的 t 進來；預設維持繁體中文）
export function patternSvg(draft, allowance, { grid = true, tr = s => s } = {}) {
  const { placed, width, height } = layoutPieces(draft, allowance);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}cm" height="${f(height)}cm" viewBox="0 0 ${f(width)} ${f(height)}">`);
  out.push(`<style>
    .cut{fill:#fbf7f0;stroke:#2b2620;stroke-width:.12}
    .sew{fill:none;stroke:#6b4f2f;stroke-width:.08;stroke-dasharray:.6 .4}
    .ref{stroke:#b9ad9c;stroke-width:.06;stroke-dasharray:.3 .3}
    .grain{stroke:#2b2620;stroke-width:.1;marker-start:url(#arr);marker-end:url(#arr)}
    .fold{fill:none;stroke:#6b4f2f;stroke-width:.08;stroke-dasharray:1.2 .4 .2 .4}
    .grommet{fill:none;stroke:#2b2620;stroke-width:.1}
    .pocket{fill:none;stroke:#b3261e;stroke-width:.12}
    .button{fill:#b3261e}
    .grid{stroke:#ece6dc;stroke-width:.04}
    text{font-family:sans-serif;fill:#2b2620}
  </style>`);
  out.push('<defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#2b2620"/></marker></defs>');
  if (grid) {
    for (let x = 0; x <= width; x += 10) out.push(`<line class="grid" x1="${x}" y1="0" x2="${x}" y2="${f(height)}"/>`);
    for (let y = 0; y <= height; y += 10) out.push(`<line class="grid" x1="0" y1="${y}" x2="${f(width)}" y2="${y}"/>`);
  }
  for (const { piece, T, cut } of placed) {
    const finish = outline(piece).map(T);
    out.push(`<g id="${piece.id}">`);
    out.push(`<path class="cut" d="${path(cut)}"/>`);
    out.push(`<path class="sew" d="${path(finish)}"/>`);
    // 臀圍線、股下線、膝線
    const xs = cut.map(p => p[0]);
    const xmin = Math.min(...xs), xmax = Math.max(...xs);
    for (const [name, y] of Object.entries(piece.marks.lines)) {
      const yy = T([0, y])[1];
      out.push(`<line class="ref" x1="${f(xmin)}" y1="${f(yy)}" x2="${f(xmax)}" y2="${f(yy)}"/>`);
      out.push(`<text x="${f(xmax + 0.8)}" y="${f(yy - 0.4)}" font-size="1.2">${tr({ hip: '臀圍線', crotch: '股下線', knee: '膝線' }[name])}</text>`);
    }
    for (const fl of piece.marks.foldLines ?? []) out.push(`<path class="fold" d="${path(fl.map(T), false)}"/>`);
    for (const g of piece.marks.grommets ?? []) { const [x, y] = T(g); out.push(`<circle class="grommet" cx="${f(x)}" cy="${f(y)}" r="0.6"/>`); }
    // 口袋記號：側縫袋口刀口、後袋滾邊位置、扣子（●）、扣眼（短線）
    const sp = piece.marks.sidePocket;
    if (sp) for (const q of [sp.top, sp.bottom]) {
      const [x, y] = T(q), dir = T([q[0] - 1, q[1]])[0] - x;
      out.push(`<line class="pocket" x1="${f(x)}" y1="${f(y)}" x2="${f(x + dir * 1.2)}" y2="${f(y)}"/>`);
    }
    if (sp) { const a = T(sp.top), b = T(sp.bottom); out.push(`<text x="${f(Math.min(a[0], b[0]) - 0.6)}" y="${f((a[1] + b[1]) / 2)}" font-size="1.1" text-anchor="end">${tr('側袋口')}</text>`); }
    const welt = piece.marks.welt;
    if (welt) out.push(`<path class="pocket" d="${path(welt.rect.map(T))}"/>`);
    for (const b of piece.marks.buttons ?? []) { const [x, y] = T(b.at); out.push(`<circle class="button" cx="${f(x)}" cy="${f(y)}" r="0.9"/>`); }
    for (const b of piece.marks.loops ?? []) { const [x, y] = T(b.at); out.push(`<path class="pocket" d="M${f(x)} ${f(y - 0.4)}h${f(T([1,0])[0] - T([0,0])[0] > 0 ? -2.5 : 2.5)}v0.8h${f(T([1,0])[0] - T([0,0])[0] > 0 ? 2.5 : -2.5)}"/>`); }
    for (const b of piece.marks.buttonholes ?? []) { const [x, y] = T(b.at); out.push(`<line class="pocket" x1="${f(x)}" y1="${f(y - 0.9)}" x2="${f(x)}" y2="${f(y + 0.9)}"/>`); }
    const [g0, g1] = piece.marks.grain.map(T);
    out.push(`<line class="grain" x1="${f(g0[0])}" y1="${f(g0[1])}" x2="${f(g1[0])}" y2="${f(g1[1])}"/>`);
    const label = `${draft.options.size} ${tr(piece.name)} ×${piece.cut}${piece.cut === 2 ? tr('（左右各一）') : ''}`;
    if (piece.row) {
      const fin = outline(piece).map(T), xs2 = fin.map(p => p[0]), ys2 = fin.map(p => p[1]);
      const w = Math.max(...xs2) - Math.min(...xs2);
      const extra = piece.id === 'waistband' ? tr('・中間虛線對折・○ 雞眼') : piece.note ? `・${tr(piece.note)}` : '';
      const fs = piece.id === 'waistband' ? 2 : 1.1;
      const lines = piece.id === 'waistband' ? [label + extra] : [label, extra.slice(1)].filter(Boolean);
      lines.forEach((t, i) => out.push(`<text x="${f(Math.min(...xs2) + (piece.id === 'waistband' ? 8 : 0.8))}" y="${f(Math.min(...ys2) + (piece.id === 'waistband' ? Math.max(...ys2) - Math.min(...ys2) - 1.5 : 2 + i * 1.5))}" font-size="${fs}">${t}</text>`));
    } else {
      const cx = g0[0] + 1.2, cy = (g0[1] + g1[1]) / 2;
      out.push(`<text x="${f(cx)}" y="${f(cy)}" font-size="3" transform="rotate(90 ${f(cx)} ${f(cy)})">${label}</text>`);
    }
    out.push('</g>');
  }
  // 10 cm 比例尺，方便列印後量測確認
  out.push(`<g><rect x="${MARGIN}" y="${f(height - 3)}" width="10" height="1" fill="#2b2620"/><text x="${MARGIN + 11}" y="${f(height - 2)}" font-size="1.4">10 cm</text></g>`);
  out.push('</svg>');
  return out.join('\n');
}
