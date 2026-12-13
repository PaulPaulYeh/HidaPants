"""整理掃描檔：去掉地面與背景，只留下樹，並把樹用到的貼圖重新排成一張乾淨的貼圖。

用法：
    python clean_scan.py <模型 .obj/.glb 或含 .obj 的 zip> <輸出資料夾> [--ground-cut 5] [--keep 1] [--tex 4096] [--box x0,x1,z0,z1]

需要：numpy、trimesh、pillow、scipy

做的事：
  1. 找地面：最低處附近、法線朝上的面，用最小平方法擬合一個平面（地面可以稍微傾斜）。
  2. 去掉離地面 --ground-cut 公分以內的所有面：地面、樹根接地處的泥土一起切掉，樹也因此跟地面分開。
  3. 把網格分成互不相連的塊，只留最大的 --keep 塊（= 樹；木板、牆、飄在空中的碎片都丟掉）。
     背景比樹大時，可以用 --box 只看某個水平範圍（公尺，模型座標）。
  4. 貼圖重新排列：只取樹用到的貼圖區塊（UV 島），緊密排進一張 --tex 大小的正方形貼圖。
     背景占掉的貼圖空間省下來，樹的每公分像素數不變或變多，AI 放大也只放大樹的部分。
  5. 輸出 clean.obj、clean.mtl、bark.jpg，以及檢查用的 preview.png（正面、側面、上面）。
之後用 build_preset.mjs 轉成網頁用的資料。
"""
import argparse, io, sys, zipfile
from pathlib import Path
import numpy as np
import trimesh
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

Image.MAX_IMAGE_PIXELS = None
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--ground-cut', type=float, default=5, help='離地面幾公分以內切掉')
ap.add_argument('--keep', type=int, default=1, help='留下最大的幾塊')
ap.add_argument('--tex', type=int, default=4096, help='新貼圖邊長上限')
ap.add_argument('--merge', type=float, default=0.5, help='幾公釐以內的頂點視為相連')
ap.add_argument('--box', default=None, help='只看這個水平範圍：x0,x1,z0,z1（公尺）')
a = ap.parse_args()
out = Path(a.out); out.mkdir(parents=True, exist_ok=True)

# ---- 讀檔（zip 先解到輸出資料夾的 src/）----
src = Path(a.src)
if src.suffix.lower() == '.zip':
    d = out / 'src'
    zipfile.ZipFile(src).extractall(d)
    src = max(d.rglob('*.obj'), key=lambda p: p.stat().st_size)
m = trimesh.load(src, force='mesh', process=False)
V = np.asarray(m.vertices, float); F = np.asarray(m.faces); UV = np.asarray(m.visual.uv, float)
mat = m.visual.material
img = getattr(mat, 'baseColorTexture', None) or getattr(mat, 'image', None)
img = img.convert('RGB')
TW, TH = img.size
print(f'讀入 {src.name}：{len(F)} 個三角形，貼圖 {TW}×{TH}')

# ---- 地面 ----
FN = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
area = np.linalg.norm(FN, axis=1); FN /= area[:, None] + 1e-12
C = V[F].mean(1)
low = C[:, 1] < np.percentile(C[:, 1], 2) + 0.10
flat = low & (np.abs(FN[:, 1]) > 0.9)
P = C[flat]
# y = ax + bz + c
A = np.c_[P[:, 0], P[:, 2], np.ones(len(P))]
coef, *_ = np.linalg.lstsq(A, P[:, 1], rcond=None)
for _ in range(3):        # 去掉離群點再擬合
    r = P[:, 1] - A @ coef
    ok = np.abs(r) < 3 * np.std(r) + 1e-4
    coef, *_ = np.linalg.lstsq(A[ok], P[ok, 1], rcond=None)
height = lambda X: (X[:, 1] - (coef[0] * X[:, 0] + coef[1] * X[:, 2] + coef[2])) / np.sqrt(1 + coef[0] ** 2 + coef[1] ** 2)
tilt = np.degrees(np.arctan(np.hypot(coef[0], coef[1])))
print(f'地面：傾斜 {tilt:.1f}°，用了 {flat.sum()} 個面')

keep = height(V)[F].min(1) > a.ground_cut / 100
if a.box:
    x0, x1, z0, z1 = map(float, a.box.split(','))
    keep &= (C[:, 0] > x0) & (C[:, 0] < x1) & (C[:, 2] > z0) & (C[:, 2] < z1)

# ---- 連通塊：距離 0.5 mm 以內的頂點視為同一點（貼圖接縫兩邊的頂點常常沒有完全對齊）----
from scipy.spatial import cKDTree
Fk = np.nonzero(keep)[0]
fv = F[Fk]
n = len(V)
pairs = cKDTree(V[np.unique(fv)]).query_pairs(a.merge / 1000, output_type='ndarray')
ids = np.unique(fv)
rows = np.r_[fv[:, 0], fv[:, 1], fv[:, 2], ids[pairs[:, 0]]]; cols = np.r_[fv[:, 1], fv[:, 2], fv[:, 0], ids[pairs[:, 1]]]
g = coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(n, n))
ncomp, lab = connected_components(g, directed=False)
flab = lab[fv[:, 0]]
sizes = np.bincount(flab, weights=area[Fk] / 2, minlength=ncomp)
order = np.argsort(-sizes)
print('最大幾塊（面積，平方公尺）：', [round(float(sizes[k]), 4) for k in order[:6]])
chosen = set(order[:a.keep].tolist())
sel = Fk[np.isin(flab, list(chosen))]
print(f'留下 {len(sel)} / {len(F)} 個三角形')

# ---- 貼圖重新排列 ----
Fs = F[sel]
# UV 島：共用「貼圖頂點」的三角形（OBJ／glTF 的頂點本來就依貼圖接縫分開）
u_used, uinv = np.unique(Fs.ravel(), return_inverse=True)
fu = uinv.reshape(-1, 3)
nu = len(u_used)
rows = np.r_[fu[:, 0], fu[:, 1], fu[:, 2]]; cols = np.r_[fu[:, 1], fu[:, 2], fu[:, 0]]
ni, ilab = connected_components(coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(nu, nu)), directed=False)
uvp = UV[u_used] * [TW, TH]
uvp[:, 1] = TH - uvp[:, 1]          # 像素座標：y 向下
PAD = 4
boxes = []
for k in range(ni):
    pts = uvp[ilab == k]
    x0, y0 = np.floor(pts.min(0)) - PAD; x1, y1 = np.ceil(pts.max(0)) + PAD
    x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(TW, x1), min(TH, y1)
    boxes.append([int(x0), int(y0), int(x1), int(y1)])
boxes = np.array(boxes)
bw, bh = boxes[:, 2] - boxes[:, 0], boxes[:, 3] - boxes[:, 1]
used_area = float((bw * bh).sum())
print(f'UV 島 {ni} 個，占原貼圖 {used_area / (TW * TH) * 100:.0f}%')

def pack(scale, S):
    """以 scale 縮放後，排進 S×S；回傳每塊的左上角，排不下回傳 None"""
    w = np.ceil(bw * scale).astype(int) + 2; h = np.ceil(bh * scale).astype(int) + 2
    pos = np.zeros((ni, 2), int)
    x = y = shelf = 0
    for k in np.argsort(-h):
        if w[k] > S: return None
        if x + w[k] > S: x = 0; y += shelf; shelf = 0
        if y + h[k] > S: return None
        pos[k] = (x + 1, y + 1); x += w[k]; shelf = max(shelf, h[k])
    return pos

repack = used_area / (TW * TH) < 0.6     # 樹已經占大部分貼圖：重排省不了空間，直接用原貼圖（不會因為重排而縮小）
# 新貼圖的邊長：原本的像素密度（scale 1）排得下的最小 2 的次方；超過上限就縮小
if repack:
    S = 1024
    while S < a.tex and pack(1.0, S) is None: S *= 2
    scale = 1.0
    while pack(scale, S) is None: scale *= 0.97
    pos = pack(scale, S)
    print(f'新貼圖 {S}×{S}，縮放 {scale:.2f}')

if not repack:
    print('樹占了大部分貼圖：沿用原貼圖')
    S = TW; atlas = img; newuv = uvp.copy(); ni = 0
else:
    atlas = Image.new('RGB', (S, S), (128, 110, 90))
    newuv = np.zeros_like(uvp)
for k in range(ni):
    x0, y0, x1, y1 = boxes[k]
    tw, th = max(1, int(np.ceil(bw[k] * scale))), max(1, int(np.ceil(bh[k] * scale)))
    patch = img.crop((x0, y0, x1, y1)).resize((tw, th), Image.LANCZOS) if scale != 1 else img.crop((x0, y0, x1, y1))
    atlas.paste(patch, (int(pos[k, 0]), int(pos[k, 1])))
    sx, sy = tw / max(1, x1 - x0), th / max(1, y1 - y0)
    mk = ilab == k
    newuv[mk, 0] = pos[k, 0] + (uvp[mk, 0] - x0) * sx
    newuv[mk, 1] = pos[k, 1] + (uvp[mk, 1] - y0) * sy
uv_out = np.c_[newuv[:, 0] / TW, 1 - newuv[:, 1] / TH] if not repack else np.c_[newuv[:, 0] / S, 1 - newuv[:, 1] / S]

# ---- 輸出 OBJ ----
Vout = V[u_used]
with open(out / 'clean.obj', 'w') as f:
    f.write('mtllib clean.mtl\nusemtl bark\n')
    f.write(''.join(f'v {x:.6f} {y:.6f} {z:.6f}\n' for x, y, z in Vout))
    f.write(''.join(f'vt {u:.6f} {v:.6f}\n' for u, v in uv_out))
    f.write(''.join(f'f {a+1}/{a+1} {b+1}/{b+1} {c+1}/{c+1}\n' for a, b, c in fu))
(out / 'clean.mtl').write_text('newmtl bark\nmap_Kd bark.jpg\n')
atlas.save(out / 'bark.jpg', quality=95, subsampling=0)

# ---- 檢查用的三視圖 ----
im = np.asarray(atlas.resize((1024, 1024)))
Cc = Vout[fu].mean(1); Uc = uv_out[fu].mean(1)
col = im[np.clip(((1 - Uc[:, 1]) * 1024).astype(int), 0, 1023), np.clip((Uc[:, 0] * 1024).astype(int), 0, 1023)]
tiles = []
for ai, bi, di, flip in ((0, 1, 2, True), (2, 1, 0, True), (0, 2, 1, False)):
    W = 500; x, y, z = Cc[:, ai], Cc[:, bi], Cc[:, di]
    sc = (W - 20) / max(np.ptp(x), np.ptp(y))
    px = ((x - x.min()) * sc + 10).astype(int)
    py = (W - 10 - (y - y.min()) * sc).astype(int) if flip else ((y - y.min()) * sc + 10).astype(int)
    o = np.argsort(z); cv = np.full((W, W, 3), 235, np.uint8)
    for dx in (0, 1):
        for dy in (0, 1):
            cv[np.clip(py[o] + dy, 0, W - 1), np.clip(px[o] + dx, 0, W - 1)] = col[o]
    tiles.append(cv)
Image.fromarray(np.concatenate(tiles, 1)).save(out / 'preview.png')
print('完成：', out)
