"""Plots from a vector layout PDF whose plot numbers are real text (e.g. TJR Township).

Usage: python extract_vector.py <layout.pdf> <out.json> [--num-color ff00ff] [--zoom 12]

* plot numbers: numeric text spans in the given colour
* plot sizes:   "<n> Sq.Yds" text inside the same plot
* plot shapes:  areas enclosed by the drawn lines (text is not drawn, so it never splits a plot)
* other areas:  green fills -> greens; enclosed white areas without a number -> roads, or water
                when bounded by blue lines (nala)

Output (PDF points): {plots:[{n, p, size, label:{x,y,h,angle}}], roads, greens, water, page}
"""
import sys, json, math, argparse, re
import numpy as np, cv2, pymupdf as fitz
from shapely.geometry import Polygon, LineString
from shapely.ops import split, unary_union

ap = argparse.ArgumentParser()
ap.add_argument('pdf'); ap.add_argument('out')
ap.add_argument('--num-color', default='ff00ff')
ap.add_argument('--zoom', type=float, default=12)
ap.add_argument('--stacked', action='store_true', help='labels are a number with its size printed just below it, both as plain numeric text in --num-color (e.g. Collaborate County)')
ap.add_argument('--fixes', default=None, help='JSON of hand-measured outlines (PDF points) for plots tracing cannot close: {plots:[{n, p:[x,y,...]}]}')
ap.add_argument('--stacked-gap', default='4.5,7.5', help='stacked mode: min,max vertical distance (pt) from the number to its size')
a = ap.parse_args()
Z = a.zoom
NUM_COLOR = int(a.num_color, 16)

doc = fitz.open(a.pdf)
page = doc[0]

# ───────────── text ─────────────
nums, sizes, spans_ = [], [], []
for b in page.get_text('dict')['blocks']:
    for line in b.get('lines', []):
        dx, dy = line['dir']
        text = ''.join(s['text'] for s in line['spans']).strip()
        for s in line['spans']:
            t = s['text'].strip()
            x0, y0, x1, y1 = s['bbox']
            if a.stacked:
                if s['color'] == NUM_COLOR and re.fullmatch(r'\d{1,3}(/[A-Za-z])?', t):
                    spans_.append(dict(t=t, x=(x0 + x1) / 2, y=(y0 + y1) / 2, h=s['size'], angle=math.atan2(dy, dx)))
                continue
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
if a.stacked:
    # number on top, its size just below (same column). Pair every span with the one under it.
    gmin, gmax = [float(v) for v in a.stacked_gap.split(',')]
    used = set(); pair_size = {}
    for i, up in enumerate(spans_):
        best = None
        for j, lo in enumerate(spans_):
            if i == j or j in used: continue
            dy, dx = lo['y'] - up['y'], abs(lo['x'] - up['x'])
            if gmin <= dy <= gmax and dx <= 3.0 and (best is None or dy < best[0]) and lo['t'].isdigit():
                best = (dy, j)
        if best:
            used.add(best[1])
            lo = spans_[best[1]]
            key = up['t'].replace('/', '').upper()
            key = str(int(key)) if key.isdigit() else str(int(re.match(r'\d+', key).group())) + key[-1]
            nums.append(dict(n=key, x=up['x'], y=up['y'], h=up['h'], angle=up['angle'], raw=up['t']))
            pair_size[key] = float(lo['t'])
    left = [sp['t'] for k, sp in enumerate(spans_) if k not in used and not any(k == j for j in used)]
    print('stacked labels paired', len(nums), '| spans left unpaired (the size half of each pair is consumed):', len(spans_) - 2 * len(nums))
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
if a.stacked:
    # plots are colour-filled (and some hatched): trace them from the dark boundary strokes only
    wo = fitz.open(); wp = wo.new_page(width=page.rect.width, height=page.rect.height)
    ws = wp.new_shape()
    # hatched blocks (mortgage plots): the hatch lines are solid diagonal strokes that would chop the plots, so
    # strokes at the hatch angle inside a hatch block are ignored and the block's own outline becomes a wall
    from shapely.geometry import Point as _Pt
    hatch_blocks = []
    for d in page.get_drawings():
        f_ = d.get('fill')
        if f_ and abs(f_[0] - 0.96) < 0.02 and abs(f_[1] - 0.95) < 0.02 and abs(f_[2] - 0.64) < 0.03 and d['rect'].width > 20 and d['rect'].height > 20:
            pts_ = [it[1] for it in d['items'] if it[0] == 'l'] + [it[2] for it in d['items'] if it[0] == 'l'][-1:]
            if len(pts_) >= 3:
                hb = Polygon([(q.x, q.y) for q in pts_]).buffer(0)
                if hb.area > 50: hatch_blocks.append(hb)
                for it in d['items']:
                    if it[0] == 'l': ws.draw_line(it[1], it[2])
                ws.finish(color=(0, 0, 0), width=0.4, closePath=False)
    for d in page.get_drawings():
        c_ = d.get('color')
        if not c_ or d.get('fill'): continue
        site_edge = abs(c_[0] - 0.73) < 0.08 and abs(c_[1] - 0.33) < 0.08 and abs(c_[2] - 0.62) < 0.08   # magenta site boundary
        if sum(c_) > 0.7 and not site_edge: continue
        keep_items = []
        for it in d['items']:
            if it[0] == 'l' and hatch_blocks:
                ang_ = math.degrees(math.atan2(it[2].y - it[1].y, it[2].x - it[1].x)) % 180
                mid_ = _Pt((it[1].x + it[2].x) / 2, (it[1].y + it[2].y) / 2)
                if abs(ang_ - 135) < 6 and any(hb.contains(mid_) and hb.exterior.distance(mid_) > 1.5 for hb in hatch_blocks): continue
            keep_items.append(it)
        for it in keep_items:
            if it[0] == 'l': ws.draw_line(it[1], it[2])
            elif it[0] == 're': ws.draw_rect(it[1])
            elif it[0] == 'qu': ws.draw_quad(it[1])
            elif it[0] == 'c': ws.draw_bezier(it[1], it[2], it[3], it[4])
        ws.finish(color=(0, 0, 0), width=max(d.get('width') or 0, 0.5 if site_edge else 0.3), closePath=bool(d.get('closePath')))
    ws.commit()
    wpix = wp.get_pixmap(matrix=fitz.Matrix(Z, Z), clip=clip, alpha=False)
    wimg = np.frombuffer(wpix.samples, np.uint8).reshape(wpix.h, wpix.w, 3)
    free = wimg.min(axis=2) > 200
green = (g > 180) & (r < 120) & (bl < 120)
if a.stacked:
    green = (abs(r - 209) < 14) & (abs(g - 227) < 14) & (abs(bl - 148) < 22)      # pale park / buffer green of this layout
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
if a.stacked:
    for p_ in plots:
        if p_['n'] in pair_size: p_['size'] = pair_size[p_['n']]
    sizes = []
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
if a.stacked:
    # roads = the layout's own grey road fills, traced exactly (every junction and road width as drawn)
    ro = fitz.open(); rp = ro.new_page(width=page.rect.width, height=page.rect.height); rs = rp.new_shape()
    for d in page.get_drawings():
        f_ = d.get('fill')
        if not f_ or abs(f_[0] - f_[1]) > 0.03 or abs(f_[1] - f_[2]) > 0.03 or abs(f_[0] - 0.38) > 0.02 or d['rect'].width * d['rect'].height < 20000: continue
        for it in d['items']:
            if it[0] == 'l': rs.draw_line(it[1], it[2])
            elif it[0] == 'c': rs.draw_bezier(it[1], it[2], it[3], it[4])
            elif it[0] == 're': rs.draw_rect(it[1])
            elif it[0] == 'qu': rs.draw_quad(it[1])
        rs.finish(fill=(0, 0, 0), color=None, even_odd=True, closePath=True)
    rs.commit()
    rpix = rp.get_pixmap(matrix=fitz.Matrix(Z, Z), clip=clip, alpha=False)
    rimg = np.frombuffer(rpix.samples, np.uint8).reshape(rpix.h, rpix.w, 3)
    rmask = (rimg.min(axis=2) < 100).astype(np.uint8)
    rc, rh = cv2.findContours(rmask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    allp_ = unary_union([Polygon(np.array(p_['p']).reshape(-1, 2)).buffer(0) for p_ in plots])
    window_ = allp_.buffer(40).envelope        # the road ends a little beyond the layout (the 100' road runs on off the page)
    roads = []
    for i_, c_ in enumerate(rc):
        if rh[0][i_][3] != -1 or len(c_) < 4: continue          # holes are attached to their outer ring below
        holes_ = [to_pt(rc[j_][:, 0, :].astype(float)) for j_ in range(len(rc)) if rh[0][j_][3] == i_ and len(rc[j_]) >= 4]
        pg = Polygon(to_pt(c_[:, 0, :].astype(float)), [h_ for h_ in holes_ if len(h_) >= 3]).buffer(0).simplify(0.04)
        pg = pg.intersection(window_)
        for g_ in (pg.geoms if hasattr(pg, 'geoms') else [pg]):
            if g_.geom_type != 'Polygon' or g_.area < 30: continue
            roads.append(dict(o=np.array(g_.exterior.coords[:-1]).round(3).ravel().tolist(),
                              h=[np.array(h_.coords[:-1]).round(3).ravel().tolist() for h_ in g_.interiors if Polygon(h_).area > 2]))
    print('roads traced from the drawing:', len(roads))
greens = []
n2, lab2 = cv2.connectedComponents(green.astype(np.uint8), connectivity=8)
for L in range(1, n2):
    m = lab2 == L
    if m.sum() < (2 * Z) ** 2: continue
    poly = poly_of(m, 0.3, 0.3)
    if poly is not None: greens.append(dict(o=np.array(poly.exterior.coords[:-1]).round(3).ravel().tolist(), h=[]))

if a.fixes:
    have_nm = {nm_['n']: nm_ for nm_ in nums}
    for fx_ in json.load(open(a.fixes))['plots']:
        nm_ = have_nm[fx_['n']]
        plots[:] = [q_ for q_ in plots if q_['n'] != fx_['n']]
        poly_ = Polygon(np.array(fx_['p']).reshape(-1, 2))
        plots.append(dict(n=fx_['n'], p=[round(v, 3) for v in fx_['p']], area=round(poly_.area, 3), size=pair_size.get(fx_['n']),
                          label=dict(x=round(nm_['x'], 3), y=round(nm_['y'], 3), h=round(nm_['h'], 3), angle=0.0), fixed=True))
        print('plot', fx_['n'], ': hand-measured outline')
for p in plots: p.pop('L', None)
ints = sorted(int(re.match(r'\d+', p['n']).group()) for p in plots)
missing_nums = [i for i in range(1, max(ints) + 1) if i not in set(ints)]
print(f'plots {len(plots)} (max {max(ints)}), missing numbers {len(missing_nums)}: {missing_nums[:40]}')
print('with size', sum(1 for p in plots if 'size' in p), 'roads', len(roads), 'water', len(water), 'greens', len(greens))
json.dump(dict(source=a.pdf.split('/')[-1], units='pdf-points', page=[page.rect.width, page.rect.height], plots=plots,
               roads=roads, water=water, greens=greens, clip=[clip.x0, clip.y0, clip.x1, clip.y1]), open(a.out, 'w'))
