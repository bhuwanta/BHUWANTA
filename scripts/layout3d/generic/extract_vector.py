"""Plots from a vector layout PDF whose plot numbers are real text (e.g. TJR Township).

Usage: python extract_vector.py <layout.pdf> <out.json> [--num-color ff00ff] [--zoom 12]

* plot numbers: numeric text spans in the given colour
* plot sizes:   "<n> Sq.Yds" text inside the same plot
* plot shapes:  areas enclosed by the drawn lines (text is not drawn, so it never splits a plot)
* other areas:  green fills -> greens; enclosed white areas without a number -> roads, or water
                when bounded by blue lines (nala)

Output (PDF points): {plots:[{n, p, size, label:{x,y,h,angle}}], roads, greens, water, page}
"""
import sys, json, math, argparse
import numpy as np, cv2, pymupdf as fitz
from shapely.geometry import Polygon, LineString
from shapely.ops import split, unary_union

ap = argparse.ArgumentParser()
ap.add_argument('pdf'); ap.add_argument('out')
ap.add_argument('--num-color', default='ff00ff')
ap.add_argument('--zoom', type=float, default=12)
a = ap.parse_args()
Z = a.zoom
NUM_COLOR = int(a.num_color, 16)

doc = fitz.open(a.pdf)
page = doc[0]

# ───────────── text ─────────────
nums, sizes = [], []
for b in page.get_text('dict')['blocks']:
    for line in b.get('lines', []):
        dx, dy = line['dir']
        text = ''.join(s['text'] for s in line['spans']).strip()
        for s in line['spans']:
            t = s['text'].strip()
            x0, y0, x1, y1 = s['bbox']
            if s['color'] == NUM_COLOR and t.isdigit():
                nums.append(dict(n=str(int(t)), x=(x0 + x1) / 2, y=(y0 + y1) / 2, h=s['size'], angle=math.atan2(dy, dx)))
        if 'sq' in text.lower():
            val = text.lower().split('sq')[0].strip().replace(',', '')
            try:
                v = float(val)
            except ValueError:
                continue
            x0, y0, x1, y1 = line['bbox']
            sizes.append(dict(v=v, x=(x0 + x1) / 2, y=(y0 + y1) / 2))
print('numbers', len(nums), 'size labels', len(sizes))

# ───────────── drawings only, rendered ─────────────
xs = [n['x'] for n in nums]; ys = [n['y'] for n in nums]
M = 40
clip = fitz.Rect(min(xs) - M, min(ys) - M, max(xs) + M, max(ys) + M) & page.rect
out = fitz.open(); op = out.new_page(width=page.rect.width, height=page.rect.height)
sh = op.new_shape()
for d in page.get_drawings():
    for it in d['items']:
        if it[0] == 'l': sh.draw_line(it[1], it[2])
        elif it[0] == 're': sh.draw_rect(it[1])
        elif it[0] == 'qu': sh.draw_quad(it[1])
        elif it[0] == 'c': sh.draw_bezier(it[1], it[2], it[3], it[4])
    sh.finish(fill=d.get('fill'), color=d.get('color'), even_odd=d.get('even_odd') or False,
              closePath=bool(d.get('closePath')), width=max(d.get('width') or 0, 0.08),
              fill_opacity=d.get('fill_opacity') or 1, stroke_opacity=d.get('stroke_opacity') or 1)
sh.commit()
pix = op.get_pixmap(matrix=fitz.Matrix(Z, Z), clip=clip, alpha=False)
img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3).astype(np.int16)
H, W = img.shape[:2]
r, g, bl = img[..., 0], img[..., 1], img[..., 2]
free = (r > 235) & (g > 235) & (bl > 235)
green = (g > 180) & (r < 120) & (bl < 120)
blue_line = (bl > 150) & (r < 140) & (bl - r > 60)
free = cv2.erode(free.astype(np.uint8), np.ones((2, 2), np.uint8))   # close hairline gaps
nlab, lab = cv2.connectedComponents(free, connectivity=4)

def to_px(x, y): return int((x - clip.x0) * Z), int((y - clip.y0) * Z)
def to_pt(c): return (c / Z + [clip.x0, clip.y0])

def poly_of(mask, eps=0.25, grow=1.2):
    cnts, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cnts: return None
    c = max(cnts, key=cv2.contourArea)
    pts = to_pt(cv2.approxPolyDP(c, eps * Z, True)[:, 0, :].astype(float))
    if len(pts) < 3: return None
    # grow by half the line width so neighbouring plots meet on the drawn line
    # grow to the line centre, then close notches left by dimension ticks that poke into the area
    p = Polygon(pts).buffer(0).buffer(grow / Z, join_style=2).buffer(0.6, join_style=2).buffer(-0.6, join_style=2).simplify(0.05)
    if p.geom_type == 'MultiPolygon':
        p = max(p.geoms, key=lambda g: g.area)
    return p if p.is_valid and not p.is_empty and p.geom_type == 'Polygon' else None

label_of = {}
for i, nm in enumerate(nums):
    X, Y = to_px(nm['x'], nm['y'])
    L = lab[Y, X] if 0 <= Y < H and 0 <= X < W else 0
    if not L:
        win = lab[max(Y - 4, 0):Y + 5, max(X - 4, 0):X + 5]; v = win[win > 0]
        L = int(np.bincount(v).argmax()) if v.size else 0
    label_of[i] = int(L)
by_label = {}
for i, L in label_of.items(): by_label.setdefault(L, []).append(i)
merged = {L: ids for L, ids in by_label.items() if L and len(ids) > 1}
missing = [nums[i]['n'] for i, L in label_of.items() if not L]
print('regions with >1 number', len(merged), [[nums[i]['n'] for i in ids] for ids in list(merged.values())[:10]], 'unplaced', missing[:20])

plots = []
for L, ids in by_label.items():
    if not L or len(ids) != 1: continue
    nm = nums[ids[0]]
    poly = poly_of(lab == L)
    if poly is None or poly.area > 4000: continue
    plots.append(dict(n=nm['n'], p=np.array(poly.exterior.coords[:-1]).round(3).ravel().tolist(), area=round(poly.area, 3),
                      label=dict(x=round(nm['x'], 3), y=round(nm['y'], 3), h=round(nm['h'], 3), angle=round(nm['angle'], 4)), L=L))
# areas holding two numbers (a divider line stops short of the edge): split between the numbers
for L, ids in merged.items():
    if len(ids) != 2: continue
    poly = poly_of(lab == L)
    if poly is None: continue
    a_, b_ = np.array([nums[ids[0]]['x'], nums[ids[0]]['y']]), np.array([nums[ids[1]]['x'], nums[ids[1]]['y']])
    d = (b_ - a_) / np.linalg.norm(b_ - a_)
    n = np.array([-d[1], d[0]])
    # each number's printed size is the label just below it; split so the two parts match those sizes
    def size_below(nm):
        best = None
        for s_ in sizes:
            dy, dx = s_['y'] - nm['y'], abs(s_['x'] - nm['x'])
            if 0 < dy < 6 * nm['h'] and dx < 6 * nm['h'] and (best is None or dy < best[0]): best = (dy, s_['v'])
        return best[1] if best else None
    sa, sb = size_below(nums[ids[0]]), size_below(nums[ids[1]])
    want = sa / (sa + sb) if sa and sb else 0.5
    def cut(t):
        # pa = the part on number A's side of the cut (behind it along d): grows steadily as t increases
        c_ = a_ + d * t
        ps = list(split(poly, LineString([c_ - n * 200, c_ + n * 200])).geoms)
        if len(ps) != 2: return None, None
        pa = min(ps, key=lambda g: (np.array(g.centroid.coords[0]) - c_) @ d)
        return pa, [g for g in ps if g is not pa][0]
    proj = (np.array(poly.exterior.coords) - a_) @ d
    lo, hi = float(proj.min()) + 1e-3, float(proj.max()) - 1e-3
    for _ in range(40):
        mid_t = (lo + hi) / 2
        pa, pb = cut(mid_t)
        if pa is None: hi = mid_t; continue
        if pa.area / poly.area < want: lo = mid_t
        else: hi = mid_t
    pa, pb = cut((lo + hi) / 2)
    if pa is None: continue
    parts = [pa, pb]
    for i, part in zip(ids, parts):
        nm = nums[i]
        plots.append(dict(n=nm['n'], p=np.array(part.exterior.coords[:-1]).round(3).ravel().tolist(), area=round(part.area, 3),
                          label=dict(x=round(nm['x'], 3), y=round(nm['y'], 3), h=round(nm['h'], 3), angle=round(nm['angle'], 4)), L=-1, split=True))
    print('split', [nums[i]['n'] for i in ids])
L_to_plot = {p['L']: p for p in plots if p['L'] > 0}
for p in plots:
    if p.get('split'):
        for s_ in sizes:
            from shapely.geometry import Point
            if Polygon(np.array(p['p']).reshape(-1, 2)).contains(Point(s_['x'], s_['y'])): p['size'] = s_['v']
for s in sizes:
    X, Y = to_px(s['x'], s['y'])
    if 0 <= Y < H and 0 <= X < W and lab[Y, X] in L_to_plot:
        L_to_plot[lab[Y, X]]['size'] = s['v']

# ───────────── roads / water / greens ─────────────
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])).tolist())
plot_labels = set(L_to_plot)
plots_union = unary_union([Polygon(np.array(p['p']).reshape(-1, 2)).buffer(0) for p in plots]).buffer(8)
roads, water = [], []
areas = np.bincount(lab.ravel())
for L in range(1, nlab):
    if L in plot_labels or L in border or L in merged: continue
    if areas[L] < (6 * Z) ** 2: continue
    m = (lab == L)
    ys_, xs_ = np.nonzero(m)
    sub = m[ys_.min():ys_.max() + 1, xs_.min():xs_.max() + 1].astype(np.uint8)
    ring = cv2.dilate(sub, np.ones((5, 5), np.uint8)) - sub
    bl_ring = blue_line[ys_.min():ys_.max() + 1, xs_.min():xs_.max() + 1][ring > 0]
    poly = poly_of(m, 0.3, 0.6)
    if poly is None: continue
    is_water = bl_ring.size and bl_ring.mean() > 0.25
    if is_water:
        (w_, h_) = cv2.minAreaRect(np.stack([xs_, ys_], 1).astype(np.float32))[1]
        is_water = max(w_, h_) / max(min(w_, h_), 1) > 4      # channels are long and thin
    # roads are the strips that serve plots; open land, nala corridors and outside roads are left out
    if not is_water and poly.intersection(plots_union).area < 0.6 * poly.area: continue
    item = dict(o=np.array(poly.exterior.coords[:-1]).round(3).ravel().tolist(), h=[np.array(h.coords[:-1]).round(3).ravel().tolist() for h in poly.interiors if Polygon(h).area > 2])
    (water if is_water else roads).append(item)
greens = []
n2, lab2 = cv2.connectedComponents(green.astype(np.uint8), connectivity=8)
for L in range(1, n2):
    m = lab2 == L
    if m.sum() < (2 * Z) ** 2: continue
    poly = poly_of(m, 0.3, 0.3)
    if poly is not None: greens.append(dict(o=np.array(poly.exterior.coords[:-1]).round(3).ravel().tolist(), h=[]))

for p in plots: p.pop('L', None)
ints = sorted(int(p['n']) for p in plots)
missing_nums = [i for i in range(1, max(ints) + 1) if i not in set(ints)]
print(f'plots {len(plots)} (max {max(ints)}), missing numbers {len(missing_nums)}: {missing_nums[:40]}')
print('with size', sum(1 for p in plots if 'size' in p), 'roads', len(roads), 'water', len(water), 'greens', len(greens))
json.dump(dict(source=a.pdf.split('/')[-1], units='pdf-points', page=[page.rect.width, page.rect.height], plots=plots,
               roads=roads, water=water, greens=greens, clip=[clip.x0, clip.y0, clip.x1, clip.y1]), open(a.out, 'w'))
