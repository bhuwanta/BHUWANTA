"""Build a 3D layout dataset for one project from its extracted plots + satellite fit.

Usage: python build.py <project.json> <out.json>

project.json (scripts/layout3d/projects/<slug>.json):
  slug, key (plot-id prefix), name, raw (extracted layout, layout units),
  georef.affine (layout unit -> global Web-Mercator px at zoom 17, from register_site.py),
  osm (cached OpenStreetMap extract; fetched with --fetch-osm if missing)

World frame matches Vian Valley: x east, y south, 1 unit = 1.43 m. Plot numbers are drawn with
the digit outlines of the Vian Valley dataset. Surroundings (roads, water, land use, villages,
houses) come from OpenStreetMap (© OpenStreetMap contributors, ODbL). Run decor.py afterwards
for trees and traffic.
"""
import sys, os, json, math, subprocess
import numpy as np
import shapely
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
cfg_path, out = sys.argv[1], sys.argv[2]
C = json.load(open(cfg_path))
R = json.load(open(os.path.join(os.path.dirname(cfg_path), C['raw'])))
# connecting roads added to the drawing (layout units): used where the drawn roads stop at the site edge
for _cn in C.get('roadConnectors', []):
    R.setdefault('roads', []).append(dict(o=[v for xy in _cn['polygon'] for v in xy], h=[]))
TEMPLATE = json.load(open(os.path.join(ROOT, 'public/data/layouts/vian-valley-shabad.json')))['digits']

def _ring(pts): return [round(v, 3) for xy in pts for v in xy]
# letter suffixes (plots such as 1A / 1B): simple block outlines at the digit height, y-down like the digits
TEMPLATE.setdefault('A', [dict(
    o=_ring([(-.95, 1.45), (-.25, -1.45), (.25, -1.45), (.95, 1.45), (.47, 1.45), (.36, .95), (-.36, .95), (-.47, 1.45)]),
    h=[_ring([(0, -.7), (.22, .35), (-.22, .35)])])])
TEMPLATE.setdefault('B', [dict(
    o=_ring([(-.8, -1.45), (.35, -1.45), (.8, -1.0), (.8, -.25), (.45, 0.0), (.9, .3), (.9, 1.0), (.45, 1.45), (-.8, 1.45)]),
    h=[_ring([(-.4, -1.1), (.25, -1.1), (.45, -.9), (.45, -.4), (.25, -.2), (-.4, -.2)]),
       _ring([(-.4, .2), (.3, .2), (.5, .45), (.5, .9), (.3, 1.1), (-.4, 1.1)])])])
rng = np.random.default_rng(1722)
Z = 17
NPX = 256 * 2 ** Z
WORLD_M = 1.43                      # metres per world unit (same as Vian Valley)

A = np.array(C['georef']['affine'], float)          # layout -> global px
allp = np.concatenate([np.array(p['p']).reshape(-1, 2) for p in R['plots']])
cx, cy = allp.mean(0)
g0 = A[:, :2] @ [cx, cy] + A[:, 2]
lat_c = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * g0[1] / NPX))))
px_per_m = NPX / (40075016.686 * math.cos(math.radians(lat_c)))
U = WORLD_M * px_per_m              # global px per world unit
O = g0.copy()                       # world origin = layout centre


def to_world(pts):
    a = np.asarray(pts, float).reshape(-1, 2)
    g = a @ A[:, :2].T + A[:, 2]
    return (g - O) / U


def ll2w(lat, lon):
    gx = (lon + 180) / 360 * NPX
    r = math.radians(lat)
    gy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * NPX
    return (gx - O[0]) / U, (gy - O[1]) / U


def w2ll(x, y):
    gx, gy = x * U + O[0], y * U + O[1]
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * gy / NPX)))), gx / NPX * 360 - 180


rot = math.atan2(A[1, 0], A[0, 0])                  # layout -> world rotation (y-down frame)
lin = math.sqrt(abs(np.linalg.det(A[:, :2]))) / U   # world units per layout unit
print(f'world units per layout unit {lin:.4f}, rotation {math.degrees(rot):.2f} deg, centre {lat_c:.6f}')


def ring_w(r):
    return to_world(r).round(2).ravel().tolist()


def polys_w(items):
    return [dict(o=ring_w(s['o']), h=[ring_w(h) for h in s.get('h', [])]) for s in items]


# ───────────── plot numbers as digit outlines ─────────────
t8 = np.array(TEMPLATE['8'][0]['o']).reshape(-1, 2)
T_H = float(t8[:, 1].max() - t8[:, 1].min())        # template digit height
T_W = float(t8[:, 0].max() - t8[:, 0].min())


def glyphs(text, x, y, height, angle):
    """Digits centred on (x, y) in world units, `height` = digit height, `angle` in world frame."""
    s = height / T_H
    adv = T_W * s * 1.18
    u = np.array([math.cos(angle), math.sin(angle)])
    res = []
    for i, ch in enumerate(text):
        if ch not in TEMPLATE: continue
        off = (i - (len(text) - 1) / 2) * adv
        res.append([ch, round(x + u[0] * off, 3), round(y + u[1] * off, 3), round(s, 4), round(angle, 4)])
    return res


def _poly_of(item):
    return Polygon(np.array(item['o']).reshape(-1, 2), [np.array(h).reshape(-1, 2) for h in item.get('h', []) if len(h) >= 6]).buffer(0)


def _to_rings(geom, simplify_tol=0.12, min_area=20.0):
    res = []
    if geom.is_empty:
        return res
    for g in (geom.geoms if hasattr(geom, 'geoms') else [geom]):
        if g.geom_type != 'Polygon' or g.area < min_area:
            continue
        g = g.simplify(simplify_tol)
        if g.is_empty or g.geom_type != 'Polygon':
            continue
        res.append(dict(o=np.array(g.exterior.coords[:-1]).round(2).ravel().tolist(),
                        h=[np.array(h.coords[:-1]).round(2).ravel().tolist() for h in g.interiors if Polygon(h).area > 4]))
    return res


def _fill_road_gaps(plot_polys, road_geom, green_polys, gap_m):
    """Pave thin verges (< 2 * gap_m) between plot rows and roads while leaving wide parks open."""
    _r = float(gap_m) / WORLD_M
    _pl = unary_union(plot_polys)
    _pk = unary_union(green_polys) if green_polys else Polygon()
    _fill = unary_union([_pl, road_geom]).buffer(_r).buffer(-_r).difference(unary_union([_pl, road_geom, _pk.buffer(0.5)]))
    return unary_union([road_geom, _fill]).difference(_pl.buffer(0.02)).buffer(0.25).buffer(-0.25)


def _xform_xy(pts, anchor, deg_cw, shift_w):
    a = np.asarray(pts, float).reshape(-1, 2) - anchor
    th = math.radians(deg_cw)
    c, s = math.cos(th), math.sin(th)
    return np.column_stack([a[:, 0] * c - a[:, 1] * s + anchor[0] + shift_w[0],
                            a[:, 0] * s + a[:, 1] * c + anchor[1] + shift_w[1]])


def _xform_geom(geom, anchor, deg_cw, shift_w):
    return shapely.transform(geom, lambda pts: _xform_xy(pts, anchor, deg_cw, shift_w))


_types_path = os.path.join(os.path.dirname(cfg_path), C['plotTypes']) if C.get('plotTypes') else None
PLOT_TYPES = json.load(open(_types_path)) if _types_path else {}      # {plot number: type key}, sampled from the layout's fills

roads, greens, water = polys_w(R.get('roads', [])), polys_w(R.get('greens', [])), polys_w(R.get('water', []))
if C.get('greenMinWidthM'):
    # drop thin verge strips drawn between plots and roads: keep parks (wide green areas) only
    def _wide(g):
        pg = _poly_of(g)
        return pg.area > 0 and 2 * pg.area / max(pg.length, 1e-6) * WORLD_M >= float(C['greenMinWidthM'])
    greens = [g for g in greens if _wide(g)]

raw_plot_items = []
for p in R['plots']:
    poly_w = to_world(p['p'])
    lb = p['label']
    lx, ly = to_world([[lb['x'], lb['y']]])[0]
    ang = lb.get('angle', 0.0) + rot
    h_world = lb['h'] * 0.72 * lin * C.get('numberScale', 1.0)
    raw_plot_items.append(dict(raw=p, poly_w=poly_w, lx=float(lx), ly=float(ly), ang=float(ang), h_world=float(h_world)))

if C.get('blockAdjustments'):
    # Split-parcel schematic drawings: adjust each parcel independently so neither overlaps real-world roads,
    # and clip schematic inter-parcel road fills to each parcel's own footprint.
    road_union = unary_union([_poly_of(r_) for r_ in roads]) if roads else Polygon()
    green_polys = [_poly_of(g_) for g_ in greens]
    adj_blocks = C['blockAdjustments']
    plot_block_idx = []
    for it in raw_plot_items:
        num = int(''.join(ch for ch in it['raw']['n'] if ch.isdigit()))
        bi = next((idx for idx, b in enumerate(adj_blocks) if b['plotRange'][0] <= num <= b['plotRange'][1]), None)
        plot_block_idx.append(bi)
    block_plot_unions = [
        unary_union([Polygon(raw_plot_items[i]['poly_w']).buffer(0) for i, bi in enumerate(plot_block_idx) if bi == b_i])
        for b_i in range(len(adj_blocks))
    ]
    green_block_idx = [
        min(range(len(adj_blocks)), key=lambda b_i: gp.distance(block_plot_unions[b_i])) if not gp.is_empty else 0
        for gp in green_polys
    ]
    new_roads, new_greens = [], []
    for b_i, blk in enumerate(adj_blocks):
        anchor_n = str(blk.get('anchorPlot', ''))
        anchor_item = next((raw_plot_items[i] for i, bi in enumerate(plot_block_idx) if bi == b_i and raw_plot_items[i]['raw']['n'] == anchor_n), None)
        if anchor_item is not None:
            anchor = np.array(Polygon(anchor_item['poly_w']).centroid.coords[0])
        else:
            anchor = np.array(block_plot_unions[b_i].centroid.coords[0])
        deg_cw = float(blk.get('rotateDeg', 0.0))
        shift_w = np.array(blk.get('shiftM', [0.0, 0.0]), float) / WORLD_M
        blk_plots = [Polygon(raw_plot_items[i]['poly_w']).buffer(0) for i, bi in enumerate(plot_block_idx) if bi == b_i]
        blk_greens = [green_polys[gi] for gi, bi in enumerate(green_block_idx) if bi == b_i]
        if blk.get('clipRoadsToBlock'):
            clip_r = float(blk.get('roadClipRadiusM', 14.0)) / WORLD_M
            env = block_plot_unions[b_i].buffer(clip_r, join_style=2).buffer(-clip_r, join_style=2)
            blk_road = road_union.intersection(env)
        else:
            blk_road = road_union.intersection(block_plot_unions[b_i].buffer(12 / WORLD_M))
        if C.get('roadsExact') and C.get('roadGapFillM'):
            blk_road = _fill_road_gaps(blk_plots, blk_road, blk_greens, float(C['roadGapFillM']))
        blk_road = _xform_geom(blk_road, anchor, deg_cw, shift_w)
        new_roads.extend(_to_rings(blk_road, 0.12))
        for gp in blk_greens:
            new_greens.extend(_to_rings(_xform_geom(gp, anchor, deg_cw, shift_w), 0.1, min_area=1.0))
        d_th = math.radians(deg_cw)
        for i, bi in enumerate(plot_block_idx):
            if bi != b_i:
                continue
            it = raw_plot_items[i]
            it['poly_w'] = _xform_xy(it['poly_w'], anchor, deg_cw, shift_w)
            nlxy = _xform_xy([[it['lx'], it['ly']]], anchor, deg_cw, shift_w)[0]
            it['lx'], it['ly'] = float(nlxy[0]), float(nlxy[1])
            it['ang'] += d_th
    roads = new_roads
    greens = new_greens
else:
    # Internal roads: where the drawing's road areas are incomplete (raster layouts), the gaps between plot
    # blocks are the roads. Merge both so every street between plots is paved.
    if C.get('roadsExact'):
        # the drawing's own road polygons (traced from its road fills): keep every junction and width as drawn
        # `roads` already holds the drawing's road polygons in world units (polys_w above)
        if C.get('roadGapFillM'):
            # the drawing leaves thin green verges between plot rows and between plots and roads; pave those narrow gaps so
            # the network reads as one connected road surface (parks, being wide, are left alone)
            _pl = [Polygon(it['poly_w']).buffer(0) for it in raw_plot_items]
            _rd = unary_union([_poly_of(r_) for r_ in roads])
            _pk = [_poly_of(g_) for g_ in greens]
            roads = _to_rings(_fill_road_gaps(_pl, _rd, _pk, float(C['roadGapFillM'])), 0.12)
    else:
        _blocks = unary_union([Polygon(it['poly_w']).buffer(0) for it in raw_plot_items])
        _close = 12 / WORLD_M                                            # wider than any internal road (~12 m)
        _gaps = _blocks.buffer(_close).buffer(-_close).difference(_blocks.buffer(0.15))
        _have = unary_union([Polygon(np.array(r['o']).reshape(-1, 2)).buffer(0) for r in roads]) if roads else Polygon()
        roads = _to_rings(unary_union([_gaps, _have]).buffer(0.3).buffer(-0.3), 0.15)

plots = []
for it in raw_plot_items:
    p = it['raw']
    poly_w = it['poly_w']
    poly = Polygon(poly_w).buffer(0)
    ang = it['ang']
    # keep numbers upright-ish for the reader
    while ang > math.pi / 2: ang -= math.pi
    while ang < -math.pi / 2: ang += math.pi
    # never larger than the plot allows
    minx, miny, maxx, maxy = poly.bounds
    h_world = min(it['h_world'], 0.42 * min(maxx - minx, maxy - miny))
    item = dict(id=f"{C['key']}-{p['n']}", v=C['key'], n=p['n'], cat=PLOT_TYPES.get(str(p['n']), 'standard'), a=round(poly.area, 1),
                p=poly_w.round(2).ravel().tolist(), g=glyphs(p['n'], it['lx'], it['ly'], h_world, ang))
    if 'size' in p: item['sz'] = p['size']
    plots.append(item)
plots.sort(key=lambda q: (int(''.join(ch for ch in q['n'] if ch.isdigit())), q['n']))

# ───────────── surroundings (OpenStreetMap) ─────────────
allw = np.concatenate([np.array(p['p']).reshape(-1, 2) for p in plots])
MARGIN = C.get('contextMarginUnits', 950)
bx0, by0 = allw.min(0) - MARGIN
bx1, by1 = allw.max(0) + MARGIN
window = box(bx0, by0, bx1, by1)
lat0, lon0 = w2ll(bx0, by1)
lat1, lon1 = w2ll(bx1, by0)
osm_path = os.path.join(os.path.dirname(cfg_path), C['osm'])
if not os.path.exists(osm_path):
    bb = f'{lat0:.5f},{lon0:.5f},{lat1:.5f},{lon1:.5f}'
    q = (f'[out:json][timeout:120];(way["highway"]({bb});way["waterway"]({bb});way["natural"="water"]({bb});'
         f'way["landuse"]({bb});way["leisure"]({bb});node["place"]({bb});'
         f'nwr["amenity"~"college|university|school|hospital|townhall"]({bb}););out geom tags;')
    subprocess.run(['curl', '-sf', '--max-time', '180', '-A', 'layout-3d-context/1.0', '--data-urlencode', f'data={q}',
                    'https://overpass-api.de/api/interpreter', '-o', osm_path], check=True)
OSM = json.load(open(osm_path))
ventures_world = unary_union([Polygon(np.array(p['p']).reshape(-1, 2)).buffer(0) for p in plots])
venture_zone = ventures_world.buffer(14)
MPU = WORLD_M
WIDTH_M = {'motorway': 30, 'trunk': 28, 'primary': 26, 'secondary': 24, 'tertiary': 14, 'unclassified': 10,
           'residential': 8, 'living_street': 7, 'service': 6}
if C.get('contextRoadWidthM'):      # one width for every surrounding road (instead of one per road class)
    WIDTH_M = {k: float(C['contextRoadWidthM']) for k in WIDTH_M}
    for _k, _v in (C.get('contextRoadWidthsM') or {}).items():       # ...except the classes listed here (e.g. the highway)
        WIDTH_M[_k] = float(_v)
road_geoms, main_lines, seg_lines, water_geoms, landuse, places, amenities = [], [], [], [], [], [], []
for e in OSM['elements']:
    t = e.get('tags', {}); geom = e.get('geometry')
    if e['type'] == 'way' and geom and len(geom) >= 2:
        hw = t.get('highway', '').replace('_link', '')
        line = LineString([ll2w(q['lat'], q['lon']) for q in geom])
        if hw in WIDTH_M:
            if not line.intersects(window): continue
            road_geoms.append(line.buffer(WIDTH_M[hw] / MPU / 2, quad_segs=4, join_style=1))
            seg_lines.append(line)
            if hw in ('motorway', 'trunk', 'primary', 'secondary'): main_lines.append(line)
        elif t.get('natural') == 'water' and len(geom) >= 4:
            water_geoms.append(Polygon([ll2w(q['lat'], q['lon']) for q in geom]).buffer(0))
        elif 'waterway' in t:
            water_geoms.append(line.buffer((6 if t['waterway'] in ('river', 'canal') else 2.5) / MPU))
        elif (t.get('landuse') or t.get('leisure')) and len(geom) >= 4:
            kind = {'farmland': 'farm', 'meadow': 'grass', 'grass': 'grass', 'park': 'park', 'orchard': 'orchard', 'forest': 'forest',
                    'residential': 'residential', 'industrial': 'industrial', 'commercial': 'industrial', 'retail': 'industrial'}.get(t.get('landuse') or t.get('leisure'))
            if kind: landuse.append((kind, Polygon([ll2w(q['lat'], q['lon']) for q in geom]).buffer(0)))
    if e['type'] == 'node' and t.get('place') in ('city', 'town', 'village', 'hamlet', 'suburb') and t.get('name'):
        x, y = ll2w(e['lat'], e['lon'])
        if window.contains(Point(x, y)):
            places.append(dict(n=t.get('name:en') or t['name'], k='town' if t['place'] == 'city' else t['place'], x=round(x, 1), y=round(y, 1)))
    if t.get('amenity') in ('college', 'university', 'hospital', 'townhall') and t.get('name'):
        gm = e.get('geometry') or ([e] if 'lat' in e else [])
        if not gm: continue
        x, y = ll2w(np.mean([q['lat'] for q in gm]), np.mean([q['lon'] for q in gm]))
        if window.contains(Point(x, y)):
            amenities.append(dict(n=t['name'].title(), k=t['amenity'], x=round(x, 1), y=round(y, 1)))


def polys_out(geom, min_area=4.0, simplify=0.25):
    res = []
    if geom.is_empty: return res
    for g in (geom.geoms if hasattr(geom, 'geoms') else [geom]):
        if g.geom_type != 'Polygon' or g.area < min_area: continue
        g = g.simplify(simplify)
        if g.is_empty or g.geom_type != 'Polygon': continue
        res.append(dict(o=np.array(g.exterior.coords[:-1]).round(2).ravel().tolist(),
                        h=[np.array(h.coords[:-1]).round(2).ravel().tolist() for h in g.interiors if Polygon(h).area > 1]))
    return res


# OSM roads stop at the site; the layout's own roads take over inside it
osm_roads = unary_union(road_geoms).intersection(window).difference(ventures_world.buffer(2)) if road_geoms else Polygon()
ctx_roads = polys_out(osm_roads, 4.0, 0.25)
ctx_water = polys_out(unary_union(water_geoms).intersection(window).difference(ventures_world.buffer(4)), 6.0, 0.3) if water_geoms else []
ctx_land = []
for kind, poly in landuse:
    for sh in polys_out(poly.intersection(window).difference(venture_zone), 20.0, 0.5): ctx_land.append(dict(k=kind, **sh))
ctx_marks = []
for ln in main_lines:
    ln = ln.intersection(window)
    for part in (ln.geoms if hasattr(ln, 'geoms') else [ln]):
        if part.geom_type != 'LineString' or part.length < 10: continue
        for s in np.arange(4, part.length - 4, 11.0):
            a_, b_ = np.array(part.interpolate(s).coords[0]), np.array(part.interpolate(min(s + 4.0, part.length)).coords[0])
            d = b_ - a_; L = np.hypot(*d)
            if L < 1e-3: continue
            n = np.array([-d[1], d[0]]) / L * 0.22
            ctx_marks.append(np.array([a_ + n, b_ + n, b_ - n, a_ - n]).round(2).ravel().tolist())

# village houses along mapped streets inside settlements
RADIUS = {'town': 420, 'suburb': 220, 'village': 140, 'hamlet': 80}
centres = [(p['x'], p['y'], RADIUS.get(p['k'], 120)) for p in places]
houses = []
if seg_lines and centres:
    settle = unary_union([Point(x, y).buffer(r, quad_segs=8) for x, y, r in centres])
    frontage = unary_union([ln.buffer(20, quad_segs=2) for ln in seg_lines]).intersection(settle)
    cores = unary_union([Point(x, y).buffer(min(r, 55), quad_segs=8) for x, y, r in centres])
    built = unary_union([frontage, cores] + [p for k, p in landuse if k == 'residential']).intersection(window)
    no_build = unary_union([osm_roads.buffer(1.5), ventures_world.buffer(25)] + ([unary_union(water_geoms).buffer(3)] if water_geoms else []))
    tree_idx = STRtree(seg_lines)
    shapely.prepare(built); shapely.prepare(no_build)
    minx, miny, maxx, maxy = built.bounds if not built.is_empty else (0, 0, 0, 0)
    STEP = 6.0
    gx, gy = np.meshgrid(np.arange(minx, maxx, STEP), np.arange(miny, maxy, STEP))
    xs = (gx + rng.random(gx.shape) * STEP).ravel(); ys = (gy + rng.random(gy.shape) * STEP).ravel()
    ok = shapely.contains_xy(built, xs, ys) & ~shapely.contains_xy(no_build, xs, ys)
    occ = set()
    for px_, py_ in zip(xs[ok], ys[ok]):
        dens = 0.3
        for x, y, r in centres:
            d = math.hypot(px_ - x, py_ - y)
            if d < r: dens = max(dens, 0.62 * (1 - (d / r) ** 2) + 0.25)
        if rng.random() > dens: continue
        cell = (int(px_ // 4), int(py_ // 4))
        if any((cell[0] + i, cell[1] + j) in occ for i in (-1, 0, 1) for j in (-1, 0, 1)): continue
        near = seg_lines[tree_idx.nearest(Point(px_, py_))]
        s = near.project(Point(px_, py_))
        a_, b_ = np.array(near.interpolate(max(0, s - 1)).coords[0]), np.array(near.interpolate(min(near.length, s + 1)).coords[0])
        ang = math.atan2(b_[1] - a_[1], b_[0] - a_[0])
        houses.append([round(px_, 1), round(py_, 1), round(3.5 + rng.random() * 3.5, 1), round(4 + rng.random() * 4, 1),
                       round(2.2 + rng.random() * 2.2 + (2.2 if rng.random() < 0.28 else 0), 1), round(ang, 3), int(rng.integers(0, 7))])
        occ.add(cell)

dataset = dict(version=1, source=R.get('source', ''), units='world', page=R.get('page', [0, 0]), digits=TEMPLATE,
               plots=plots, roads=roads, greens=greens, water=water, marks=ctx_marks, trees=[],
               bounds=[round(bx0, 1), round(by0, 1), round(bx1, 1), round(by1, 1)],
               geo=dict(zoom=Z, origin=[round(float(O[0]), 3), round(float(O[1]), 3)], pxPerUnit=round(U, 6), metersPerUnit=WORLD_M),
               context=dict(roads=ctx_roads, water=ctx_water, landuse=ctx_land, houses=houses, places=places, amenities=amenities,
                            attribution='© OpenStreetMap contributors'))
json.dump(dataset, open(out, 'w'), separators=(',', ':'))
print(f"{len(plots)} plots, {len(roads)} roads, {len(greens)} greens, {len(water)} water | context: {len(ctx_roads)} roads, "
      f"{len(ctx_land)} land use, {len(places)} places, {len(amenities)} amenities, {len(houses)} houses")
print('centre lat/lon', [round(v, 6) for v in w2ll(*allw.mean(0))])
