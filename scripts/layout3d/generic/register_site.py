"""Fit an extracted layout onto satellite imagery (known scale; search position + small rotation).

Usage: python register_site.py <raw.json> <mosaic.png> <tile_x0> <tile_y0> <zoom> <m_per_unit> <lat> <rot_min,rot_max> [search x0,y0,x1,y1]

The layout's roads (filled) are matched against bright, road-like lines of the imagery (white top-hat).
Prints the affine "layout unit -> global Web-Mercator pixel" for the project config. The imagery is
only used to measure this transform; it is never shipped with the site.
"""
import sys, json, math
import numpy as np, cv2
from shapely.geometry import Polygon
from shapely.ops import unary_union

raw, mosaic = sys.argv[1], sys.argv[2]
tx0, ty0, z = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
m_per_unit, lat = float(sys.argv[6]), float(sys.argv[7])
rmin, rmax = [float(v) for v in sys.argv[8].split(',')]
D = json.load(open(raw))
sat = cv2.imread(mosaic)
sx0 = sy0 = 0
if len(sys.argv) > 9:
    sx0, sy0, sx1, sy1 = [int(v) for v in sys.argv[9].split(',')]
    sat = sat[sy0:sy1, sx0:sx1]
g = cv2.cvtColor(sat, cv2.COLOR_BGR2GRAY).astype(np.float32)
# roads can be lighter (gravel tracks) or darker (fresh asphalt / bitumen in new layouts) than the land
POLARITY = sys.argv[10] if len(sys.argv) > 10 else 'bright'
se = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
road_like = cv2.morphologyEx(g, cv2.MORPH_BLACKHAT if POLARITY == 'dark' else cv2.MORPH_TOPHAT, se)
target = cv2.GaussianBlur(road_like, (3, 3), 0)

m_per_px = 156543.03392 * math.cos(math.radians(lat)) / 2 ** z
k = m_per_unit / m_per_px                       # imagery px per layout unit
allp = np.concatenate([np.array(p['p']).reshape(-1, 2) for p in D['plots']])
x0, y0 = allp.min(0) - 20; x1, y1 = allp.max(0) + 20
R = 4.0                                          # template oversampling
Wt, Ht = int((x1 - x0) * k * R), int((y1 - y0) * k * R)
tm = np.zeros((Ht, Wt), np.uint8)
def P(ring): a = np.array(ring, float).reshape(-1, 2); return ((a - [x0, y0]) * k * R * 8).astype(np.int32)
FORCE_GAPS = len(sys.argv) > 11 and sys.argv[11] == 'gaps'
if D['roads'] and sum(len(r['o']) for r in D['roads']) > 40 and not FORCE_GAPS:
    for sh in D['roads']: cv2.fillPoly(tm, [P(sh['o'])], 1, cv2.LINE_8, 3)
else:
    # no usable road outlines: the gaps between plot blocks are the roads
    from shapely.geometry import box as _box
    blocks = unary_union([Polygon(np.array(p['p']).reshape(-1, 2)).buffer(0) for p in D['plots']])
    close = max(25, 12 / m_per_unit)                  # ~12 m: wider than any internal road, so blocks join across roads
    hull = blocks.buffer(close).buffer(-close)
    roads_g = hull.difference(blocks.buffer(0.5 / m_per_unit))
    for g_ in (roads_g.geoms if hasattr(roads_g, 'geoms') else [roads_g]):
        if g_.geom_type != 'Polygon' or g_.area < 50: continue
        cv2.fillPoly(tm, [P(np.array(g_.exterior.coords).ravel())], 1, cv2.LINE_8, 3)
        for h in g_.interiors: cv2.fillPoly(tm, [P(np.array(h.coords).ravel())], 0, cv2.LINE_8, 3)
tm = cv2.resize(tm.astype(np.float32), (max(1, int(Wt / R)), max(1, int(Ht / R))), interpolation=cv2.INTER_AREA)
h0, w0 = tm.shape

def score(deg):
    M = cv2.getRotationMatrix2D((w0 / 2, h0 / 2), deg, 1.0)
    c, s = abs(M[0, 0]), abs(M[0, 1])
    nw, nh = int(w0 * c + h0 * s) + 2, int(w0 * s + h0 * c) + 2
    M[0, 2] += nw / 2 - w0 / 2; M[1, 2] += nh / 2 - h0 / 2
    t = cv2.warpAffine(tm, M, (nw, nh))
    if nw >= target.shape[1] or nh >= target.shape[0]: return -1, None, None
    r = cv2.matchTemplate(target, t, cv2.TM_CCOEFF_NORMED)
    _, v, _, loc = cv2.minMaxLoc(r)
    return v, M, loc

best = max(((score(d)[0], d) for d in np.arange(rmin, rmax + 1e-6, 1.0)))
best = max(((score(d)[0], d) for d in np.arange(best[1] - 1, best[1] + 1.01, 0.1)))
v, d = best
_, M, loc = score(d)
# layout unit -> template px -> rotated template px -> mosaic px -> global px
A = np.vstack([M, [0, 0, 1]]) @ np.array([[k, 0, -x0 * k], [0, k, -y0 * k], [0, 0, 1]])
A[0, 2] += loc[0] + sx0 + tx0 * 256
A[1, 2] += loc[1] + sy0 + ty0 * 256
scale_g = 2 ** (17 - z)                          # express at zoom 17 like the other projects
A17 = A.copy(); A17[:, :] *= scale_g
print(json.dumps(dict(zoom=17, score=round(float(v), 3), rotationDeg=round(float(d), 2),
                      affine=[[round(float(q), 6) for q in row] for row in A17[:2]])))
