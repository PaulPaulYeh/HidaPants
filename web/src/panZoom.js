// SVG 平移縮放：滾輪以游標為中心放大縮小、拖曳移動、雙擊回到整張。用改 viewBox 的方式，線條與文字放大後仍然清楚。
export function attachPanZoom(svg, { minZoom = 0.5, maxZoom = 40 } = {}) {
  let base = null, vb = null, drag = null;
  const apply = () => svg.setAttribute('viewBox', vb.map(v => +v.toFixed(3)).join(' '));
  // 螢幕座標 → SVG 座標
  const toSvg = (cx, cy) => {
    const m = svg.getScreenCTM();
    if (!m) return [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2];
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  function zoomAt(cx, cy, factor) {
    if (!vb) return;
    const z = base[2] / (vb[2] * factor);
    if (z < minZoom || z > maxZoom) return;
    const [px, py] = toSvg(cx, cy);
    vb = [px - (px - vb[0]) * factor, py - (py - vb[1]) * factor, vb[2] * factor, vb[3] * factor];
    apply();
  }

  svg.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)));
  }, { passive: false });
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.button !== 1) return;
    drag = { x: e.clientX, y: e.clientY, vb: [...vb] };
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    const s = svg.getScreenCTM()?.a || 1;      // 每個 SVG 單位幾個螢幕像素
    vb = [drag.vb[0] - (e.clientX - drag.x) / s, drag.vb[1] - (e.clientY - drag.y) / s, vb[2], vb[3]];
    apply();
  });
  const end = () => { drag = null; svg.classList.remove('dragging'); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('dblclick', () => reset());

  function reset() { if (base) { vb = [...base]; apply(); } }
  return {
    // 新的版型：第一次（或使用者還沒縮放過）就顯示整張；縮放過就保留目前的視角
    setBase(viewBox) {
      const nb = viewBox.split(/[\s,]+/).map(Number);
      const untouched = !vb || vb.every((v, i) => Math.abs(v - base[i]) < 1e-6);
      base = nb;
      if (untouched) vb = [...nb];
      apply();
    },
    reset,
    zoomIn: () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.4); },
    zoomOut: () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.4); },
  };
}
