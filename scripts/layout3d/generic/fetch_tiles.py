"""Download satellite tiles around a point and stitch them (verification / fitting only; never shipped).

Usage: python fetch_tiles.py <lat> <lon> <zoom> <radius_tiles> <out_dir>
Writes <out_dir>/mosaic.png and prints the tile origin (x0 y0) for register_site.py.
"""
import sys, os, math, subprocess
import numpy as np, cv2
lat, lon, z, r, out = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
os.makedirs(out, exist_ok=True)
n = 2 ** z
cx = int((lon + 180) / 360 * n); rr = math.radians(lat)
cy = int((1 - math.log(math.tan(rr) + 1 / math.cos(rr)) / math.pi) / 2 * n)
x0, y0 = cx - r, cy - r
im = np.zeros(((2 * r + 1) * 256, (2 * r + 1) * 256, 3), np.uint8)
for ty in range(cy - r, cy + r + 1):
    for tx in range(cx - r, cx + r + 1):
        f = os.path.join(out, f'{z}_{ty}_{tx}.jpg')
        if not os.path.exists(f) or os.path.getsize(f) == 0:
            subprocess.run(['curl', '-s', '--max-time', '20', '-A', 'layout-3d-verify/1.0', '-o', f,
                            f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{ty}/{tx}'])
        t = cv2.imread(f)
        if t is not None: im[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256] = t
cv2.imwrite(os.path.join(out, 'mosaic.png'), im)
X = (lon + 180) / 360 * n * 256 - x0 * 256
Y = (1 - math.log(math.tan(rr) + 1 / math.cos(rr)) / math.pi) / 2 * n * 256 - y0 * 256
v = cv2.resize(im, None, fx=0.6, fy=0.6); cv2.circle(v, (int(X * 0.6), int(Y * 0.6)), 9, (0, 0, 255), 2)
cv2.imwrite(os.path.join(out, 'mosaic_small.png'), v)
print(x0, y0, 'pin px', round(X), round(Y), 'size', im.shape[1], im.shape[0])
