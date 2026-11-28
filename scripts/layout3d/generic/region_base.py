"""Shared backdrop for the regional views (Nearby Locations, ORR & RRR): highways and lakes around Hyderabad.

Usage: python region_base.py <out.json> [--release 2026-11-18.0]

Source: Overture Maps transportation + base themes, which are built from OpenStreetMap
(© OpenStreetMap contributors, ODbL; Overture Maps Foundation). Read straight from Overture's public
S3 bucket with DuckDB (pip install duckdb); only the row groups inside the bounding box are fetched.

* roads  motorway / trunk / primary. The ORR is left out (each project's region file draws it).
         Segments are joined into continuous lines per class and simplified to 25-50 m, which keeps
         every junction where it is, so roads stay connected.
* water  lakes and reservoirs larger than 0.4 km², outlines simplified to 40 m.
Coordinates are flat [lat, lon, lat, lon, ...] lists at 4 decimals (~11 m).
"""
import sys, json, math, argparse
from shapely import wkt as WKT
from shapely.geometry import Polygon
from shapely.ops import linemerge, unary_union
import shapely

ap = argparse.ArgumentParser()
ap.add_argument('out')
ap.add_argument('--release', default='2026-11-18.0')
a = ap.parse_args()

BBOX = (77.80, 16.70, 79.10, 18.00)             # lon/lat; covers the RRR and every project around it
LAT0, LON0 = 17.4, 78.4
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110574


def to_m(g):
    return shapely.transform(g, lambda c: [[(x - LON0) * KX, (y - LAT0) * KY] for x, y in c])


def flat(coords):
    out = []
    for x, y in coords:
        out += [round(y / KY + LAT0, 4), round(x / KX + LON0, 4)]
    return out


import duckdb  # noqa: E402  (only needed here)
con = duckdb.connect()
con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
S3 = f's3://overturemaps-us-west-2/release/{a.release}'
WHERE = f'bbox.xmin < {BBOX[2]} AND bbox.xmax > {BBOX[0]} AND bbox.ymin < {BBOX[3]} AND bbox.ymax > {BBOX[1]}'

roads = con.execute(f"""
  SELECT class, coalesce(names.primary, ''), ST_AsText(geometry)
  FROM read_parquet('{S3}/theme=transportation/type=segment/*', hive_partitioning=1)
  WHERE {WHERE} AND subtype = 'road' AND class IN ('motorway', 'trunk', 'primary')""").fetchall()
water = con.execute(f"""
  SELECT ST_AsText(geometry)
  FROM read_parquet('{S3}/theme=base/type=water/*', hive_partitioning=1)
  WHERE {WHERE} AND subtype IN ('lake', 'reservoir', 'water', 'pond', 'river')
    AND ST_GeometryType(geometry) IN ('POLYGON', 'MULTIPOLYGON')""").fetchall()
print('segments', len(roads), 'water polygons', len(water))

out = dict(attribution='© OpenStreetMap contributors · Overture Maps', release=a.release, bbox=BBOX,
           roads={}, water=[])
for cls, tol in (('motorway', 25), ('trunk', 35), ('primary', 50)):
    lines = [to_m(WKT.loads(w)) for c, n, w in roads if c == cls and 'outer ring road' not in n.lower()]
    merged = linemerge(unary_union(lines))
    parts = [p.simplify(tol) for p in (merged.geoms if hasattr(merged, 'geoms') else [merged]) if p.length >= 60]
    out['roads'][cls] = [flat(p.coords) for p in parts]
    print(f'{cls:9s} {len(lines):5d} segments -> {len(parts):4d} lines, {sum(p.length for p in parts) / 1000:6.0f} km, '
          f'{sum(len(p.coords) for p in parts)} points')

polys = []
for (w,) in water:
    g = to_m(WKT.loads(w))
    polys += list(g.geoms) if hasattr(g, 'geoms') else [g]
lakes = unary_union([p.buffer(0) for p in polys if p.area > 2e4])      # touching parts of one lake become one
for p in (lakes.geoms if hasattr(lakes, 'geoms') else [lakes]):
    if p.area < 4e5:
        continue
    s = Polygon(p.exterior).simplify(40)
    if s.is_valid and s.area > 2e5:
        out['water'].append(flat(list(s.exterior.coords)[:-1]))
print('lakes', len(out['water']))
json.dump(out, open(a.out, 'w'), separators=(',', ':'))
import os  # noqa: E402
print('bytes', os.path.getsize(a.out))
