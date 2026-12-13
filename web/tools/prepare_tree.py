"""把 Polycam 掃描的 Y 字樹幹整理成網頁用的資料（只需要跑一次）。

用法：
    python prepare_tree.py <textured.obj 所在資料夾> <輸出資料夾，例如 ../public/tree>

需要：numpy、trimesh、pillow（pip install numpy trimesh pillow）

做的事：
  1. 去掉地面與枝幹頂端的平切口，只留樹皮。
  2. 換成「褲子座標」（公分）：樹倒過來，分岔點在原點，樹幹往上（= 腰臀），兩根枝幹往下（= 褲管）。
     X = 穿著者的左手邊，Y 向上，Z 向前。較粗的枝幹放在 +X（左腳）。
  3. 每 1 公分高切一刀，記錄樹的骨架：整體（聯集）與左右兩半各自的中心與平均半徑。
  4. 輸出 tree.bin（三角形頂點與貼圖座標）、tree.json（骨架）、bark.jpg（樹皮貼圖）。
"""
import json, shutil, sys
from pathlib import Path
import numpy as np
import trimesh

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
obj = next(src.glob('*.obj'))
tex = next(p for p in src.glob('*.jp*g') if '_norm' not in p.name and '_occl' not in p.name)

m = trimesh.load(obj, force='mesh', process=False)
V = np.asarray(m.vertices, float)
F = np.asarray(m.faces)
UV = np.asarray(m.visual.uv, float)

# ---- 找分岔點：由下往上切片，連通區塊從 1 個變成 2 個的位置 ----
def components(P, cell=0.006):
    """平面點雲的連通區塊（格子＋膨脹），回傳每個點的區塊編號（-1 = 太小的雜點）"""
    mn = P.min(0)
    ij = ((P - mn) / cell).astype(int) + 4
    occ = np.zeros(ij.max(0) + 5, bool)
    occ[ij[:, 0], ij[:, 1]] = True
    for _ in range(2):   # 膨脹兩格，把樹皮表面的小縫補起來
        o = occ.copy()
        o[1:] |= occ[:-1]; o[:-1] |= occ[1:]; o[:, 1:] |= occ[:, :-1]; o[:, :-1] |= occ[:, 1:]
        occ = o
    lab = -np.ones(occ.shape, int)
    n = 0
    for s in zip(*np.nonzero(occ)):
        if lab[s] >= 0: continue
        stack = [s]; lab[s] = n
        while stack:
            a, b = stack.pop()
            for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (a + da, b + db)
                if occ[q] and lab[q] < 0: lab[q] = n; stack.append(q)
        n += 1
    ids = lab[ij[:, 0], ij[:, 1]]
    counts = np.bincount(ids, minlength=n)
    ids[counts[ids] < 15] = -1
    return ids, [k for k in range(n) if counts[k] >= 15]

ground = V[:, 1].min()
ys = np.arange(ground + 0.06, V[:, 1].max(), 0.005)
# 連續 4 片（2 cm）都是兩個大區塊才算分岔，避免樹皮雜點誤判
fork_y, run = None, []
for y in ys:
    if y < ground + 0.15: continue
    P = V[np.abs(V[:, 1] - y) < 0.004][:, [0, 2]]
    if len(P) < 30: continue
    ids, comps = components(P)
    sizes = sorted((ids == k).sum() for k in comps)
    two = len(comps) == 2 and sizes[0] > 0.25 * sizes[1]
    run = run + [y] if two else []
    if len(run) == 4: fork_y = run[0]; break
assert fork_y is not None, '找不到分岔點'
P = V[np.abs(V[:, 1] - (fork_y - 0.02)) < 0.004]
fork_c = P.mean(0)

# 兩根枝幹：分岔點上方 10 cm 的兩個區塊
P = V[np.abs(V[:, 1] - (fork_y + 0.10)) < 0.004]
ids, comps = components(P[:, [0, 2]])
cents = [P[ids == k].mean(0) for k in comps]
r_est = [np.linalg.norm(P[ids == k][:, [0, 2]] - c[[0, 2]], axis=1).mean() for k, c in zip(comps, cents)]
big, small = (0, 1) if r_est[0] > r_est[1] else (1, 0)
split_dir = cents[big][[0, 2]] - cents[small][[0, 2]]
split_dir /= np.linalg.norm(split_dir)          # 從細枝指向粗枝（水平面）

# ---- 換到褲子座標 ----
# 樹的水平方向：e_x = split_dir（粗枝 → 褲子 +X），e_z = 與它垂直（→ 褲子 +Z，正面）
ex = np.array([split_dir[0], 0, split_dir[1]])
ez = np.cross(ex, [0, 1, 0]); ez /= np.linalg.norm(ez)
# 倒過來：樹的 +Y → 褲子 −Y。要保持右手座標，倒過來的同時 Z 也跟著反向
def to_pants(p):
    d = (p - fork_c) * 100
    return np.stack([d @ ex, -(d[:, 1]), -(d @ ez)], 1)

Vp = to_pants(V)

# ---- 只留樹皮：去掉地面附近與枝幹頂端的平切口 ----
C = Vp[F].mean(1)
N = np.cross(Vp[F[:, 1]] - Vp[F[:, 0]], Vp[F[:, 2]] - Vp[F[:, 0]])
N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
trunk_top = (fork_c[1] - (ground + 0.08)) * 100      # 樹幹最上面（原本靠地面那端），離地 8 cm 以上才是乾淨的樹皮
keep = C[:, 1] < trunk_top
# 枝幹末端：每一側最低處往上 1.5 cm 之內、法線接近垂直的面是鋸開的切口
for s in (1, -1):
    side = (C[:, 0] * s > 0) & (C[:, 1] < -5)
    if side.any():
        lo = C[side, 1].min()
        keep &= ~(side & (C[:, 1] < lo + 1.5) & (np.abs(N[:, 1]) > 0.7))
F2 = F[keep]
print(f'分岔點 y={fork_y:.3f} m，保留 {keep.sum()} / {len(F)} 個三角形')

# ---- 骨架：每 1 cm 一層 ----
def ring(P):
    if len(P) < 12: return None
    c = P[:, [0, 2]].mean(0)
    r = np.linalg.norm(P[:, [0, 2]] - c, axis=1).mean()
    return [round(float(c[0]), 3), round(float(c[1]), 3), round(float(r), 3)]

Vk = Vp[np.unique(F2)]
y_lo, y_hi = Vk[:, 1].min(), Vk[:, 1].max()
levels = []
for y in np.arange(np.ceil(y_lo), np.floor(y_hi) + 1, 1.0):
    S = Vk[np.abs(Vk[:, 1] - y) < 0.5]
    levels.append({'y': float(y), 'all': ring(S), 'L': ring(S[S[:, 0] > 0]), 'R': ring(S[S[:, 0] <= 0])})

def end_of(s):
    S = Vk[(Vk[:, 0] * s > 0) & (Vk[:, 1] < -5)]
    return float(S[:, 1].min())

# 貼圖密度：樹皮每公分有幾個像素（貼圖面積 ÷ 表面積）
Tp = Vp[F2]; Tu = UV[F2]
area3 = 0.5 * np.linalg.norm(np.cross(Tp[:, 1] - Tp[:, 0], Tp[:, 2] - Tp[:, 0]), axis=1).sum()
e1, e2 = Tu[:, 1] - Tu[:, 0], Tu[:, 2] - Tu[:, 0]
from PIL import Image
tw, th = Image.open(tex).size
areaT = 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum() * tw * th
px_per_cm = float(np.sqrt(areaT / area3))

meta = {
    'units': 'cm', 'pxPerCm': round(px_per_cm, 1), 'forkY': 0.0, 'trunkTop': float(min(trunk_top, y_hi)),
    'legEnd': {'L': end_of(1), 'R': end_of(-1)},
    'levels': levels, 'triangles': int(len(F2)),
    'texture': 'bark.jpg', 'source': obj.name,
}
(out / 'tree.json').write_text(json.dumps(meta, ensure_ascii=False))
pos = Vp[F2].astype(np.float32).reshape(-1)
uv = UV[F2].astype(np.float32).reshape(-1)
with open(out / 'tree.bin', 'wb') as f:
    f.write(np.array([len(F2)], np.uint32).tobytes()); f.write(pos.tobytes()); f.write(uv.tobytes())
shutil.copy(tex, out / 'bark.jpg')
print('樹幹長', round(meta['trunkTop'], 1), 'cm；枝幹長 L', round(-meta['legEnd']['L'], 1), 'R', round(-meta['legEnd']['R'], 1))
for lv in levels[::8]: print(lv)
