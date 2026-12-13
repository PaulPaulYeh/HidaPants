// 3D 褲子檢視器（Three.js）
import * as THREE from 'three';
import { t } from './i18n.js';
import { treeFetch } from './treeStore.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const PIECE_TINT = {
  'front-L': '#e9dcc6', 'front-R': '#dfe7d6',
  'back-L': '#e7d2c8', 'back-R': '#d6dde7',
  waistband: '#efe9df',
};
const PIECE_LABEL = { 'front-L': '左前片', 'front-R': '右前片', 'back-L': '左後片', 'back-R': '右後片', waistband: '腰頭' };

// 10 cm 方格貼圖：用版片座標（公分）貼上去，可以直接看出布面有沒有變形、布紋方向是否垂直
function gridTexture() {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, N, N);
  g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, 0, N / 2, N / 2); g.fillRect(N / 2, N / 2, N / 2, N / 2);
  g.strokeStyle = 'rgba(60,40,20,0.35)'; g.lineWidth = 2;
  g.strokeRect(1, 1, N - 2, N - 2);
  g.strokeStyle = 'rgba(60,40,20,0.15)'; g.lineWidth = 1;
  for (let i = 1; i < 10; i++) { const p = (i * N) / 10; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, N); g.moveTo(0, p); g.lineTo(N, p); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 木紋貼圖（鈕扣、繩扣）：淺色櫸木底＋細長年輪紋
function woodTexture() {
  const W = 256, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#c49a6c'; g.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const y0 = rnd() * H, amp = 1 + rnd() * 3, ph = rnd() * 6;
    g.strokeStyle = `rgba(${90 + rnd() * 30},${55 + rnd() * 20},${30},${0.12 + rnd() * 0.25})`;
    g.lineWidth = 0.6 + rnd() * 1.6;
    g.beginPath();
    for (let x = 0; x <= W; x += 4) { const y = y0 + Math.sin(x / 40 + ph) * amp; x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 木頭鈕扣：圓餅，邊緣微圓、中間略凹，四個扣眼
function buttonGeometry(r = 0.9, t = 0.32) {
  const pts = [[0, t * 0.35], [r * 0.55, t * 0.38], [r * 0.7, t * 0.5], [r * 0.9, t * 0.5], [r, t * 0.3], [r, -t * 0.3], [r * 0.9, -t * 0.5], [0, -t * 0.5]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 28);
}

// 文字標籤（永遠面向鏡頭）
function label(text, color = '#5a3d22') {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = 'bold 44px "Noto Sans TC", sans-serif';
  c.width = Math.ceil(g.measureText(text).width) + 24; c.height = 60;
  g.font = 'bold 44px "Noto Sans TC", sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 12, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  sp.scale.set(c.width / 12, c.height / 12, 1);
  sp.renderOrder = 10;
  return sp;
}

export class PantsViewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    container.append(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f3efe8');
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    this.camera.position.set(110, 90, 260);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 55, 0);
    this.controls.enableDamping = true;

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b8a990', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.8);
    sun.position.set(80, 200, 140);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 140, bottom: -10, near: 10, far: 500 });
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight('#ffffff', 0.6);
    rim.position.set(-120, 80, -160);
    this.scene.add(rim);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(120, 64), new THREE.ShadowMaterial({ opacity: 0.12 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.grid = gridTexture();
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.mode = 'grid';          // 布面：grid（10 cm 方格）、bark（樹皮）、plain（素色）
    this.outer = [];             // [{ id, mat }] 每片布外側的材質
    this.bark = new Map();       // 片 id → 樹皮貼圖

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode) {
    this.mode = mode;
    this.applySurface();
  }

  // 布面貼圖：樹皮圖是「版片座標」的圖，用 repeat/offset 對到網格的 uv（uv = 版片座標 ÷ 10，y 取負）
  applySurface() {
    for (const { id, mat } of this.outer) {
      const bark = this.bark.get(id);
      if (this.mode === 'bark' && bark) { mat.map = bark; mat.color.set('#ffffff'); }
      else { mat.map = this.mode === 'grid' ? this.grid : null; mat.color.set(PIECE_TINT[id] ?? '#ddd'); }
      mat.needsUpdate = true;
    }
  }

  // images：barkWorker 的輸出 [{ id, x0, y0, w, h, width, height, data }]
  setBarkImages(images) {
    for (const t of this.bark.values()) t.dispose();
    this.bark.clear();
    for (const im of images) {
      const tex = new THREE.DataTexture(im.data, im.width, im.height, THREE.RGBAFormat);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 8;
      // 圖的第 0 列 = 版片 y0（上緣）；uv.y = -y/10
      tex.repeat.set(10 / im.w, -10 / im.h);
      tex.offset.set(-im.x0 / im.w, -im.y0 / im.h);
      tex.needsUpdate = true;
      this.bark.set(im.id, tex);
    }
    this.applySurface();
  }

  // 旁邊擺一棵倒過來的樹（真實大小，分岔點對齊褲子胯下），對照花紋從哪裡來
  async setTreeVisible(v, base = '/', dir = this.treeDir ?? 'tree/') {
    this.showTree = v;
    if (this.treeMesh && dir !== this.treeDir) {        // 換了一棵樹：舊的拿掉
      this.scene.remove(this.treeMesh);
      this.treeMesh.geometry.dispose(); this.treeMesh.material.map?.dispose(); this.treeMesh.material.dispose();
      this.treeMesh = null; this.treeMarks = null;
    }
    this.treeDir = dir;
    if (v && !this.treeMesh && !this.treeLoading) {
      this.treeLoading = true;
      const [bin, tex] = await Promise.all([
        treeFetch(base, dir, 'tree.bin').then(r => r.arrayBuffer()),
        treeFetch(base, dir, 'bark.jpg').then(r => r.blob()).then(async b => {
          const url = URL.createObjectURL(b);
          try { return await new THREE.TextureLoader().loadAsync(url); } finally { URL.revokeObjectURL(url); }
        }),
      ]);
      this.treeLoading = false;
      if (dir !== this.treeDir) return this.setTreeVisible(this.showTree, base);   // 載入途中又換樹了
      const n = new Uint32Array(bin, 0, 1)[0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, 4, n * 9), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, 4 + n * 36, n * 6), 2));
      g.computeVertexNormals();
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      this.treeMesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide }));
      this.treeMesh.castShadow = true;
      // 太大的樹（往右伸到褲子那邊）就縮小顯示：以分岔點為中心縮放，胯下仍對齊褲子胯下
      g.computeBoundingBox();
      this.treeBox = g.boundingBox;
      this.treeScale = Math.min(1, 36 / Math.max(1, g.boundingBox.max.x));
      this.treeMesh.scale.setScalar(this.treeScale);
      this.scene.add(this.treeMesh);
      this.treeLoading = false;
    }
    if (this.treeMesh) {
      this.treeMesh.visible = this.showTree;
      this.treeMesh.position.set(-70, this.crotchY ?? 79, 0);
      if (this.pendingMarks) this.setTreeMarkers(this.pendingMarks);
    }
  }

  // 在樹上標出褲子各部位對到哪裡：m = { top, crotch, hems: [{ y, ring, name }], rings, front: [dx, dz] }（樹的座標）
  setTreeMarkers(m) {
    this.pendingMarks = m;
    if (!this.treeMesh) return;
    if (this.treeMarks) { this.treeMesh.remove(this.treeMarks); this.treeMarks.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); }); }
    const g = new THREE.Group();
    const circle = ([cx, cz, r], y, color) => {
      const pts = [];
      for (let k = 0; k <= 64; k++) { const a = (k / 64) * Math.PI * 2; pts.push(new THREE.Vector3(cx + (r + 1.2) * Math.cos(a), y, cz + (r + 1.2) * Math.sin(a))); }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, depthTest: false }));
      line.renderOrder = 9;
      g.add(line);
    };
    const k = 1 / (this.treeScale ?? 1);      // 樹縮小顯示時，標籤與間距維持原本大小
    const tag = (text, x, y, z, color) => { const l = label(text, color); l.position.set(x, y, z); l.scale.multiplyScalar(k); g.add(l); };
    const T = m.rings.trunk;
    circle(T, m.top, '#c0392b'); tag(t('腰頭上緣'), T[0] - T[2] - 14 * k, m.top, T[1], '#c0392b');
    circle(T, m.crotch, '#d35400'); tag(t('胯下'), T[0] - T[2] - 10 * k, m.crotch, T[1], '#d35400');
    for (const h of m.hems) { circle(h.ring, h.y, '#2c6e49'); tag(h.name, h.ring[0] + (h.ring[0] > 0 ? 1 : -1) * (h.ring[2] + 10 * k), h.y, h.ring[1], '#2c6e49'); }
    // 正面方向：從樹幹中心指出去
    const y = (m.top + m.crotch) / 2, dir = new THREE.Vector3(m.front[0], 0, m.front[1]).normalize();
    const arrow = new THREE.ArrowHelper(dir, new THREE.Vector3(T[0], y, T[1]), T[2] + 14, 0xc0392b, 4, 2.5);
    arrow.traverse(o => { if (o.material) { o.material.depthTest = false; o.renderOrder = 9; } });
    g.add(arrow);
    tag(t('正面'), T[0] + dir.x * (T[2] + 19), y, T[1] + dir.z * (T[2] + 19), '#c0392b');
    if (k > 1.01 && this.treeBox) tag(t('縮小顯示 {p}%', { p: Math.round(100 / k) }), T[0], this.treeBox.max.y + 6 * k, T[1], '#5a3d22');
    this.treeMarks = g;
    this.treeMesh.add(g);
  }

  // 同時看到褲子與旁邊的樹
  viewBoth() {
    this.controls.target.set(-35, 60, 0);
    this.camera.position.set(-35, 80, 340);
  }

  setPants(data) {
    this.clear();
    this.data = data;
    for (const p of data.pieces) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p.positions, 3));
      // 版片座標（公分）÷ 10 → 一格 10 cm；y 向下所以取負
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(p.uvs.map((v, i) => (i % 2 ? -v : v) / 10), 2));
      geo.setIndex(p.indices);
      geo.computeVertexNormals();

      const outer = new THREE.MeshStandardMaterial({
        color: PIECE_TINT[p.id] ?? '#ddd', roughness: 0.9, side: THREE.FrontSide,
        map: this.mode === 'grid' ? this.grid : null,
      });
      const inner = new THREE.MeshStandardMaterial({ color: '#8a8173', roughness: 1, side: THREE.BackSide });
      const m1 = new THREE.Mesh(geo, outer), m2 = new THREE.Mesh(geo, inner);
      m1.castShadow = true;
      m1.userData = { id: p.id, label: PIECE_LABEL[p.id] };
      this.group.add(m1, m2);
      this.group.add(this.seamLines(p));
      this.outer.push({ id: p.id, mat: outer });
    }
    this.crotchY = data.length - data.crotchY;   // 包覆形狀的 crotchY 是版片座標
    this.applySurface();
    if (this.treeMesh) this.treeMesh.position.y = this.crotchY;
  }

  // 版片邊緣（縫線）畫成深色線條
  seamLines(p) {
    const { positions: P, rows, cols } = p;
    const pts = [];
    const v = i => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    const edge = idx => { for (let k = 1; k < idx.length; k++) pts.push(v(idx[k - 1]), v(idx[k])); };
    const left = [], right = [];
    for (let r = 0; r < rows; r++) { left.push(r * (cols + 1)); right.push(r * (cols + 1) + cols); }
    if (p.pieceId !== 'waistband') { edge(left); edge(right); }
    edge([...Array(cols + 1).keys()]);
    edge([...Array(cols + 1).keys()].map(c => (rows - 1) * (cols + 1) + c));
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#5a4630' }));
  }

  // ===== 布料模擬模式 =====
  clear() {
    for (const c of [...this.group.children]) { c.geometry?.dispose(); this.group.remove(c); }
    this.cloth = null;
    this.outer = [];
  }

  setClothModel(msg) {
    this.clear();
    this.data = null;
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#d9d4cc', roughness: 0.8 });
    this.bodyGroup = new THREE.Group();
    for (const m of msg.body) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
      g.setIndex(m.indices); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, bodyMat);
      mesh.material.side = THREE.DoubleSide;
      this.bodyGroup.add(mesh);
    }
    this.bodyGroup.visible = this.showBody ?? true;
    this.group.add(this.bodyGroup);

    const pieces = msg.render.map(r => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(r.map.length * 3), 3));
      const uv = new Float32Array(r.uvs.length);
      for (let i = 0; i < uv.length; i += 2) { uv[i] = r.uvs[i] / 10; uv[i + 1] = -r.uvs[i + 1] / 10; }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(r.indices, 1));
      const outer = new THREE.MeshStandardMaterial({ color: PIECE_TINT[r.id] ?? '#ddd', roughness: 0.92, side: THREE.FrontSide, map: this.mode === 'grid' ? this.grid : null });
      const inner = new THREE.MeshStandardMaterial({ color: '#8a8173', roughness: 1, side: THREE.BackSide });
      const m1 = new THREE.Mesh(geo, outer), m2 = new THREE.Mesh(geo, inner);
      m1.castShadow = true;
      this.group.add(m1, m2);
      this.outer.push({ id: r.id, mat: outer });
      return { r, geo };
    });

    // 配件
    const wood = new THREE.MeshStandardMaterial({ color: '#ffffff', map: this.wood ??= woodTexture(), roughness: 0.55 });
    const holeMat = new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 0.9 });
    const metal = new THREE.MeshStandardMaterial({ color: '#b8b0a4', roughness: 0.3, metalness: 0.8 });
    const loopMat = new THREE.MeshStandardMaterial({ color: '#cdbfa8', roughness: 0.95 });
    const parts = msg.attach.map(a => {
      if (a.type === 'pocketLine') {
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(a.line.length * 3), 3));
        const line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: '#2a211a', linewidth: 2 }));
        this.group.add(line);
        return { a, line };
      }
      if (a.type === 'loop') {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), loopMat);
        this.group.add(mesh);
        return { a, mesh };
      }
      let mesh;
      if (a.type === 'button') {
        mesh = new THREE.Group();
        const disc = new THREE.Mesh(buttonGeometry(), wood);
        disc.castShadow = true;
        mesh.add(disc);
        for (const [x, z] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
          const h = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 8), holeMat);
          h.position.set(x, 0.12, z);
          mesh.add(h);
        }
      } else mesh = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.2, 8, 20), metal);   // 雞眼
      this.group.add(mesh);
      return { a, mesh };
    });

    // 抽繩＋木頭繩扣
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#efe9de', roughness: 0.85 });
    const tipMat = new THREE.MeshStandardMaterial({ color: '#5b4a3a', roughness: 0.5, metalness: 0.3 });
    const ropes = msg.ropes.map(() => {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), ropeMat);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.0, 10), tipMat);
      mesh.castShadow = true;
      this.group.add(mesh, tip);
      return { mesh, tip };
    });
    this.lockAt = msg.lockAt;
    let lock = null;
    if (msg.ropes.length === 2 && msg.lockAt != null) {
      // 橫放的木頭圓筒，兩端倒圓角
      const L = 2.4, r = 0.75;
      const prof = [[0, -L / 2], [r * 0.7, -L / 2], [r, -L / 2 + 0.25], [r, L / 2 - 0.25], [r * 0.7, L / 2], [0, L / 2]].map(([x, y]) => new THREE.Vector2(x, y));
      lock = new THREE.Mesh(new THREE.LatheGeometry(prof, 24), wood);
      lock.castShadow = true;
      this.group.add(lock);
    }

    this.cloth = { pieces, parts, ropes, lock };
    this.crotchY = msg.crotchY;
    if (this.treeMesh) this.treeMesh.position.y = this.crotchY;
    this.applySurface();
    this.updateCloth(msg.positions, msg.ropes);
  }

  updateCloth(X, ropes) {
    if (!this.cloth) return;
    const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const { r, geo } of this.cloth.pieces) {
      const pos = geo.attributes.position.array, map = r.map;
      for (let i = 0; i < map.length; i++) { const g = map[i] * 3; pos[i * 3] = X[g]; pos[i * 3 + 1] = X[g + 1]; pos[i * 3 + 2] = X[g + 2]; }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }
    // 黏在布上的點：位置＋法線（法線朝外）
    const at = (b, lift) => {
      const P = k => new THREE.Vector3(X[b.p[k] * 3], X[b.p[k] * 3 + 1], X[b.p[k] * 3 + 2]);
      const a = P(0), c = P(1), d = P(2);
      const p = a.clone().multiplyScalar(b.w[0]).add(c.clone().multiplyScalar(b.w[1])).add(d.clone().multiplyScalar(b.w[2]));
      const n = c.clone().sub(a).cross(d.clone().sub(a)).normalize();
      if (n.x * p.x + n.z * p.z < 0) n.negate();
      return { p: p.addScaledVector(n, lift), n };
    };
    for (const part of this.cloth.parts) {
      const a = part.a;
      if (a.type === 'pocketLine') {
        const lp = part.line.geometry.attributes.position.array;
        a.line.forEach((b, i) => { const { p } = at(b, 0.15); lp[i * 3] = p.x; lp[i * 3 + 1] = p.y; lp[i * 3 + 2] = p.z; });
        part.line.geometry.attributes.position.needsUpdate = true;
      } else if (a.type === 'loop') {
        // 扣環：從後片側縫拉過袋口，套在鈕扣下面
        const A = at(a.from, 0.12), B = at(a.to, 0.2);
        const mid = A.p.clone().lerp(B.p, 0.5).addScaledVector(A.n.clone().add(B.n).normalize(), 0.12);
        const curve = new THREE.QuadraticBezierCurve3(A.p, mid, B.p);
        part.mesh.geometry.dispose();
        part.mesh.geometry = new THREE.TubeGeometry(curve, 10, 0.16, 6, false);
      } else {
        const { p, n } = at(a.at, a.type === 'grommet' ? 0.15 : 0.45);
        part.mesh.position.copy(p);
        if (a.type === 'grommet') part.mesh.lookAt(p.clone().add(n));
        else part.mesh.quaternion.setFromUnitVectors(up, n);
      }
    }
    // 抽繩
    ropes?.forEach((rx, k) => {
      const pts = [];
      for (let i = 0; i < rx.length; i += 3) pts.push(new THREE.Vector3(rx[i], rx[i + 1], rx[i + 2]));
      const curve = new THREE.CatmullRomCurve3(pts);
      const { mesh, tip } = this.cloth.ropes[k];
      mesh.geometry.dispose();
      mesh.geometry = new THREE.TubeGeometry(curve, pts.length * 2, 0.3, 8, false);
      const end = pts[pts.length - 1], before = pts[pts.length - 3];
      tip.position.copy(end);
      tip.quaternion.setFromUnitVectors(up, end.clone().sub(before).normalize());
    });
    const lock = this.cloth.lock;
    if (lock && ropes?.length === 2) {
      const k = this.lockAt * 3, A = ropes[0], B = ropes[1];
      const pa = new THREE.Vector3(A[k], A[k + 1], A[k + 2]), pb = new THREE.Vector3(B[k], B[k + 1], B[k + 2]);
      lock.position.copy(pa).lerp(pb, 0.5);
      // 圓筒沿兩條繩子的方向（繩子從圓筒中間穿過，所以圓筒軸＝繩子走向）
      const dir = new THREE.Vector3(A[k + 3] - A[k - 3] + B[k + 3] - B[k - 3], A[k + 4] - A[k - 2] + B[k + 4] - B[k - 2], A[k + 5] - A[k - 1] + B[k + 5] - B[k - 1]).normalize();
      lock.quaternion.setFromUnitVectors(up, dir);
    }
  }

  setBodyVisible(v) { this.showBody = v; if (this.bodyGroup) this.bodyGroup.visible = v; }

  view(name) {
    const d = 270, t = this.controls.target;
    const pos = { front: [0, 70, d], back: [0, 70, -d], side: [d, 70, 0], three: [110, 90, 260] }[name];
    this.camera.position.set(t.x + pos[0], pos[1], t.z + pos[2]);
  }
}
