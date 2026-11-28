"""Regional context for a project's "Nearby Locations" and "ORR & RRR" views.

Usage: python region.py <projects/<slug>.json> <out.json> [--refresh-routes]

Reads the "region" block of the project config:
  start      [lat, lon] of the site entrance (project pin and start of every route)
  landmarks  [{n, sub, k, lat, lon, src}]: places to connect. Each position is checked against
             OpenStreetMap, Overture Maps places or satellite imagery ("src" records which).
  cities     [{n, k, lat, lon}]: a few orientation labels for the ORR & RRR view
  baseUrl    shared backdrop of highways and lakes (see region_base.py)

Shared input: ../data/hyderabad_rings_osm.json (fetch_osm.sh --rings), the ORR motorway ways and
the Regional Ring Road ways mapped on OpenStreetMap (© OpenStreetMap contributors, ODbL).

Output ([lat, lon] coordinates):
  orr        one closed centre line (both carriageways merged), the point nearest the project and
             the aerial distance to it
  rrr        only alignments that are mapped on OpenStreetMap; no hand-drawn guesses
  landmarks  each with its driving route (public OSRM router, cached in projects/<slug>/routes.json),
             road km and free-flow minutes. The short access stretch from the site to the first
             mapped road is added to km / min.
"""
import sys, os, json, math, subprocess, time
import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
cfg_path, out = sys.argv[1], sys.argv[2]
REFRESH = '--refresh-routes' in sys.argv
C = json.load(open(cfg_path))
G = C['region']
RINGS = json.load(open(os.path.join(HERE, '..', 'data', 'hyderabad_rings_osm.json')))

# local metres (equirectangular around Hyderabad; < 0.3 % error over the RRR area)
LAT0, LON0 = 17.4, 78.4
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110574


def to_m(lat, lon):
    return (lon - LON0) * KX, (lat - LAT0) * KY


def to_ll(x, y):
    return round(y / KY + LAT0, 5), round(x / KX + LON0, 5)


def line_ll(line):
    return [list(to_ll(x, y)) for x, y in line.coords]


def ways(pred):
    return [LineString([to_m(q['lat'], q['lon']) for q in e['geometry']]) for e in RINGS['elements']
            if e['type'] == 'way' and len(e.get('geometry', [])) >= 2 and pred(e.get('tags', {}))]


# ───────────── ORR: one closed centre line ─────────────
# Both carriageways are mapped as separate one-way ways (and split at every bridge and toll plaza).
# Buffered together they form one band around the city; the centre of that band is the road.
orr_ways = ways(lambda t: t.get('ref') == 'ORR' and t.get('highway') == 'motorway')
band = unary_union([w.buffer(60, quad_segs=4) for w in orr_ways])
band = max(band.geoms if hasattr(band, 'geoms') else [band], key=lambda g: g.area)
hole = max(band.interiors, key=lambda h: Polygon(h).area)
outer, inner = LineString(band.exterior.coords), LineString(hole.coords)
n = int(outer.length // 40)
mid = []
for i in range(n):
    e = outer.interpolate(i * outer.length / n)
    j = inner.interpolate(inner.project(e))
    mid.append(((e.x + j.x) / 2, (e.y + j.y) / 2))
mid = np.array(mid)
K = 6                                            # circular moving average: removes the buffer's facets
pad = np.r_[mid[-K:], mid, mid[:K]]
mid = np.stack([np.convolve(pad[:, d], np.ones(2 * K + 1) / (2 * K + 1), 'valid') for d in (0, 1)], 1)
orr = LineString(np.r_[mid, mid[:1]]).simplify(15)
assert orr.is_ring, 'ORR centre line is not closed'
orr_km = orr.length / 1000
assert 150 < orr_km < 166, f'ORR length {orr_km:.1f} km (expected ~158)'
# ORR ways off the ring: the 4.7 km spur from the Nanakramguda interchange north to Gachibowli.
# One carriageway is enough at this scale; its loose end is joined to the ring at the interchange.
spurs = []
off = [w for w in orr_ways if max(orr.distance(Point(p)) for p in w.coords) > 200]
if off:
    u = unary_union(off)
    merged = linemerge(u) if u.geom_type == 'MultiLineString' else u
    for part in sorted(merged.geoms if hasattr(merged, 'geoms') else [merged], key=lambda g: -g.length):
        if part.length < 1000 or any(part.hausdorff_distance(s) < 150 for s in spurs):
            continue                             # short ramp pieces / the other carriageway
        a, b = Point(part.coords[0]), Point(part.coords[-1])
        coords = list(part.coords)
        if orr.distance(a) < orr.distance(b):
            coords.insert(0, orr.interpolate(orr.project(a)).coords[0])
        else:
            coords.append(orr.interpolate(orr.project(b)).coords[0])
        spurs.append(LineString(coords).simplify(15))
print('ORR spurs', [f'{s.length / 1000:.1f} km' for s in spurs])

start = G['start']
P = Point(to_m(*start))
near = orr.interpolate(orr.project(P))
aerial = P.distance(near) / 1000

# ───────────── RRR: only what is mapped ─────────────
rrr_lines = []
for status in ('construction', 'proposed', 'open'):
    if status == 'open':
        pred = lambda t: 'Regional Ring Road' in t.get('name', '') and t.get('highway') not in ('construction', 'proposed')
    else:
        pred = lambda t, s=status: 'Regional Ring Road' in t.get('name', '') and t.get('highway') == s
    ws = ways(pred)
    if not ws:
        continue
    u = unary_union(ws)
    merged = linemerge(u) if u.geom_type == 'MultiLineString' else u
    for part in (merged.geoms if hasattr(merged, 'geoms') else [merged]):
        part = part.simplify(30)
        if part.length > 2000:
            rrr_lines.append(dict(status=status, l=line_ll(part)))

# ───────────── RRR: the official 100 m wide alignment, when the project config points at it ─────────────
rrr_extra = {}
if G.get('rrrFile'):
    off = json.load(open(os.path.join(HERE, '..', '..', '..', G['rrrFile'])))
    rrr_lines = [dict(status=l.get('status', 'proposed'), l=l['l']) for l in off['lines']]
    rrr_extra = dict(sub=off['sub'], source=off['source'])
    # how far the project is from the alignment, and whether it lies inside the ring (the lines joined into one loop)
    segs = [LineString([to_m(a, b) for a, b in l['l']]) for l in rrr_lines]
    near_r = min(segs, key=lambda sg: sg.distance(Point(to_m(*start[:2]))))
    rrr_extra['nearestKm'] = round(near_r.distance(Point(to_m(*start[:2]))) / 1000, 1)
    ring_pts = []
    for sg in sorted(segs, key=lambda sg: -sg.length)[:2]:
        ring_pts.append(list(sg.coords))
    if len(ring_pts) == 2:
        a_, b_ = ring_pts
        loop = a_ + (b_ if math.hypot(a_[-1][0] - b_[0][0], a_[-1][1] - b_[0][1]) < math.hypot(a_[-1][0] - b_[-1][0], a_[-1][1] - b_[-1][1]) else b_[::-1])
        pg = Polygon(loop).buffer(0)
        if pg.is_valid and pg.area > 0:
            rrr_extra['projectInside'] = bool(pg.contains(Point(to_m(*start[:2]))))
            print('RRR loop area %.0f km2; project inside: %s; nearest alignment %.1f km' % (pg.area / 1e6, rrr_extra['projectInside'], rrr_extra['nearestKm']))

# ───────────── landmarks: driving routes ─────────────
route_cache_path = os.path.join(os.path.dirname(cfg_path), C['slug'], 'routes.json')
cache = {} if REFRESH or not os.path.exists(route_cache_path) else json.load(open(route_cache_path))


def osrm(a, b):
    key = f'{a[0]:.6f},{a[1]:.6f}>{b[0]:.6f},{b[1]:.6f}'
    if key not in cache:
        url = (f'https://router.project-osrm.org/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}'
               '?overview=full&geometries=geojson&steps=false')
        d = json.loads(subprocess.run(['curl', '-sf', '--max-time', '40', '-A', 'layout-3d-context/1.0', url],
                                      capture_output=True, text=True, check=True).stdout)
        r = d['routes'][0]
        cache[key] = dict(m=r['distance'], s=r['duration'], access=d['waypoints'][0]['distance'],
                          end=d['waypoints'][1]['distance'], coords=r['geometry']['coordinates'])
        time.sleep(1.1)                         # the public router asks for at most one request a second
    return cache[key]


ACCESS_MPS = 25 / 3.6                            # site access road, ~25 km/h
landmarks = []
for lm in G['landmarks']:
    r = osrm(start, (lm['lat'], lm['lon']))
    km = (r['m'] + r['access']) / 1000
    minutes = (r['s'] + r['access'] / ACCESS_MPS) / 60
    pts = [to_m(*start)] + [to_m(la, lo) for lo, la in r['coords']] + [to_m(lm['lat'], lm['lon'])]
    path = LineString(pts).simplify(12)
    landmarks.append(dict(n=lm['n'], sub=lm.get('sub'), lat=lm['lat'], lon=lm['lon'], k=lm['k'],
                          km=round(km, 1) if km < 10 else round(km), min=max(1, round(minutes)), route=line_ll(path),
                          **({'bmin': lm['bmin']} if 'bmin' in lm else {}), **({'points': lm['points']} if lm.get('points') else {})))
    print(f"  {lm['n']:<34} {landmarks[-1]['km']:>5} km  ~{landmarks[-1]['min']:>3} min  "
          f"(access {r['access']:.0f} m, end snap {r['end']:.0f} m, {len(path.coords)} pts)")
landmarks.sort(key=lambda l: l['km'])
os.makedirs(os.path.dirname(route_cache_path), exist_ok=True)
json.dump(cache, open(route_cache_path, 'w'))

region = dict(
    attribution='© OpenStreetMap contributors · routes & drive times: OSRM (approx.)',
    project=dict(name=C['name'], lat=start[0], lon=start[1]),
    orr=dict(name='Outer Ring Road (ORR)', lines=[line_ll(orr)] + [line_ll(s) for s in spurs],
             aerialKm=round(aerial, 1) if aerial < 10 else round(aerial),
             nearest=list(to_ll(near.x, near.y))),
    rrr=dict(**{**dict(name='Regional Ring Road (RRR)', lines=rrr_lines,
             sub=('Northern section as mapped (Sangareddy – Choutuppal)' + ('; southern arc indicative, not yet mapped' if G.get('southIndicative') else '')) if rrr_lines else 'Alignment not mapped yet',
             # optional dashed southern arc, joined to the mapped section: only when the project config supplies it
             **({'southIndicative': G['southIndicative']} if G.get('southIndicative') and not G.get('rrrFile') else {})), **rrr_extra}),
    cities=G.get('cities', []),
    landmarks=landmarks,
    links=G.get('links', []),
    labels=G.get('labels', []),
    **({'unpinned': G['unpinned']} if G.get('unpinned') else {}),
)
if G.get('baseUrl'):
    region['baseUrl'] = G['baseUrl']
json.dump(region, open(out, 'w'), separators=(',', ':'))
print(f'ORR centre line {orr_km:.1f} km, {len(orr.coords)} pts, nearest {aerial:.1f} km at {region["orr"]["nearest"]}')
print('RRR', [(l['status'], len(l['l'])) for l in rrr_lines], '| landmarks', len(landmarks), '| bytes', os.path.getsize(out))
