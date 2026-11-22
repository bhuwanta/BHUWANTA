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
TEMPLATE = json.load(open(os.path.join(ROOT, 'public/data/layouts/vian-valley-shabad.json')))['digits']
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


plots = []
for p in R['plots']:
    poly_w = to_world(p['p'])
    poly = Polygon(poly_w).buffer(0)
    lb = p['label']
    lx, ly = to_world([[lb['x'], lb['y']]])[0]
    ang = lb.get('angle', 0.0) + rot
    # keep numbers upright-ish for the reader
    if ang > math.pi / 2: ang -= math.pi
    if ang < -math.pi / 2: ang += math.pi
    h_world = lb['h'] * 0.72 * lin * C.get('numberScale', 1.0)
    # never larger than the plot allows
    minx, miny, maxx, maxy = poly.bounds
    h_world = min(h_world, 0.42 * min(maxx - minx, maxy - miny))
    item = dict(id=f"{C['key']}-{p['n']}", v=C['key'], n=p['n'], cat='standard', a=round(poly.area, 1),
                p=poly_w.round(2).ravel().tolist(), g=glyphs(p['n'], lx, ly, h_world, ang))
    if 'size' in p: item['sz'] = p['size']
    plots.append(item)
plots.sort(key=lambda q: int(q['n']))

roads, greens, water = polys_w(R.get('roads', [])), polys_w(R.get('greens', [])), polys_w(R.get('water', []))
# Internal roads: where the drawing's road areas are incomplete (raster layouts), the gaps between plot
# blocks are the roads. Merge both so every street between plots is paved.
_blocks = unary_union([Polygon(np.array(p['p']).reshape(-1, 2)).buffer(0) for p in plots])
_close = 12 / WORLD_M                                            # wider than any internal road (~12 m)
_gaps = _blocks.buffer(_close).buffer(-_close).difference(_blocks.buffer(0.15))
_have = unary_union([Polygon(np.array(r['o']).reshape(-1, 2)).buffer(0) for r in roads]) if roads else Polygon()
_all = unary_union([_gaps, _have]).buffer(0.3).buffer(-0.3)
roads = []
for g in (_all.geoms if hasattr(_all, 'geoms') else [_all]):
    if g.geom_type != 'Polygon' or g.area < 20: continue
    g = g.simplify(0.15)
    roads.append(dict(o=np.array(g.exterior.coords[:-1]).round(2).ravel().tolist(),
                      h=[np.array(h.coords[:-1]).round(2).ravel().tolist() for h in g.interiors if Polygon(h).area > 4]))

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
