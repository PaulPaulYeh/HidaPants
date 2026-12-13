"""樹皮貼圖 AI 放大＋銳化（印刷用，只需要跑一次）。

用法：
    python upscale_bark.py [--size 8192] [--exe realesrgan/realesrgan-ncnn-vulkan.exe] [--tree ../public/tree] [--gpu 1]
    上傳的樹：--tree ../public/trees/<編號>（編號就是 public/trees/ 底下的資料夾名）

需要：pillow（pip install pillow），以及 Real-ESRGAN 的 Windows 版
    https://github.com/xinntao/Real-ESRGAN/releases （realesrgan-ncnn-vulkan-*-windows.zip，解壓到 tools/realesrgan/）

做的事：
  1. 用 Real-ESRGAN（realesrgan-x4plus，照片用的模型）把 bark.jpg 放大 4 倍（4096 → 16384，用顯示卡算）。
  2. 縮回 --size（預設 8192，原圖的 2 倍）：AI 放大後再縮小，細節比直接放大 2 倍清楚，檔案也不會大到瀏覽器讀不動。
  3. 輕微銳化（unsharp mask），印在布上會稍微變柔，先補一點。
  4. 存成 tree/bark_hd.jpg。網頁輸出印刷檔時會自動改用這張（3D 預覽仍用原圖，比較快）。
"""
import argparse, subprocess, sys, tempfile, time
from pathlib import Path
from PIL import Image, ImageFilter

here = Path(__file__).parent
ap = argparse.ArgumentParser()
ap.add_argument('--size', type=int, default=8192, help='輸出貼圖邊長（像素）')
ap.add_argument('--exe', default=str(here / 'realesrgan' / 'realesrgan-ncnn-vulkan.exe'))
ap.add_argument('--tree', default=str(here.parent / 'public' / 'tree'))
ap.add_argument('--tile', type=int, default=256, help='分塊大小（顯示卡記憶體小就調小）')
ap.add_argument('--gpu', default='1', help='顯示卡編號（這台：0 = AMD 890M 內顯，1 = RTX 5060）')
a = ap.parse_args()

Image.MAX_IMAGE_PIXELS = None
src = Path(a.tree) / 'bark.jpg'
dst = Path(a.tree) / 'bark_hd.jpg'
with tempfile.TemporaryDirectory() as tmp:
    inp, out = Path(tmp) / 'in.png', Path(tmp) / 'out_x4.png'
    Image.open(src).convert('RGB').save(inp)
    t0 = time.time()
    print('Real-ESRGAN x4 放大中（用顯示卡，約數分鐘）…', flush=True)
    r = subprocess.run([a.exe, '-i', str(inp), '-o', str(out), '-n', 'realesrgan-x4plus', '-t', str(a.tile), '-g', a.gpu],
                       cwd=Path(a.exe).parent)
    if r.returncode != 0 or not out.exists():
        sys.exit('Real-ESRGAN 執行失敗')
    print(f'放大完成 {time.time() - t0:.0f} 秒，縮到 {a.size} 並銳化…', flush=True)
    im = Image.open(out).convert('RGB')
    im = im.resize((a.size, a.size), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    im.save(dst, quality=93, subsampling=0)
print('完成：', dst, f'{dst.stat().st_size / 1e6:.1f} MB')
