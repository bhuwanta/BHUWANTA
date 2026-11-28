# Layout PDF → 3D dataset

Builds `public/data/layouts/vian-valley-shabad.json` (consumed by
`src/components/3d/layout`) straight from the developer's **vector** layout PDF,
so the 3D twin is an exact copy of the brochure: no tracing, no texture blur.

```bash
python3 -m pip install -r scripts/layout3d/requirements.txt
scripts/layout3d/run.sh            # regenerates the JSON and runs the data test
```

| Step | What it does |
| --- | --- |
| `replay.py` | Re-draws every vector path except text glyphs and renders at 6×, giving clean plot regions separated by the black divider lines. |
| `extract.py` | Labels each plot region, reads plot numbers from the vector digit outlines (each digit has a unique path signature; 6/9 resolved by Procrustes rotation), traces exact polygons. |
| `fix.py` | Splits regions where a divider stops short of the block edge (cut along the real divider), adds plots whose numbers are live text (01–39), assigns ventures (VV1 / VV2 / JC). |
| `export.py` | Exports roads (with holes), stream, greens, lane markings, tree positions, digit outlines and plots with legend category. |
| `geo.py` | Places each venture at its real position (transforms in `georef.json`, fitted against satellite imagery with `register.py`) and adds real surroundings from OpenStreetMap: roads with consistent widths, villages, place names, access roads joining venture roads to the network. |
| `decor.py` | Builds the drivable road graph for the ambient traffic and plants avenue / park / countryside trees (never on plots, water or driving lanes). |
| `region.py` | `vian-valley-region.json`: ORR, RRR (mapped north + indicative south) and nearby landmarks with approx. drive times, for the "Nearby" and "ORR & RRR" views. |
| `preview.py` | 2D render of the JSON for a visual diff against the PDF. |

Venture boundaries and the PDF anchors for digit templates are specific to this
brochure. For a different project's PDF, adjust `venture()` in `fix.py`/`audit`
and the `anchors` in `extract.py`/`export.py`.

`tests/layout3d-data.test.mjs` asserts complete numbering per venture
(Vian Valley-1 1–1342 except 639, which the brochure skips; Vian Valley-2 1–240;
Jubilee Central 1–107), that glyphs spell each number, and that polygons are valid.

OpenStreetMap extracts live in `data/` (refresh with `fetch_osm.sh`). Map data © OpenStreetMap
contributors (ODbL) — the viewer shows this credit. Drive times were measured once with the public
OSRM router and are labelled approximate.

## Other projects (`generic/`)

One config per project in `projects/<slug>.json` (+ its folder with the extracted layout, OSM cache and any
hand-measured fixes). Steps:

| Step | Script |
| --- | --- |
| Vector PDF with plot numbers as text (TJR) | `generic/extract_vector.py <pdf> <raw.json>` |
| Raster layout image (Maple Homes, RPL County) | `generic/extract_raster.py <image> <raw.json> --label oval\|circle\|text …` (exact options are stored in the project config under `extract`) |
| Satellite imagery for fitting (not shipped) | `generic/fetch_tiles.py <lat> <lon> <zoom> <radius> <dir>` |
| Fit layout to the ground | `generic/register_site.py …` → `georef` in the project config |
| World dataset + surroundings | `generic/build.py projects/<slug>.json public/data/layouts/<slug>.json` |
| Trees and traffic | `decor.py public/data/layouts/<slug>.json` |

Regional views (Nearby Locations, ORR & RRR):

| Step | Script |
| --- | --- |
| ORR / RRR ways from OpenStreetMap | `fetch_osm.sh --rings` → `data/hyderabad_rings_osm.json` |
| Shared map backdrop: highways and lakes (Overture Maps, read with DuckDB) | `generic/region_base.py public/data/layouts/hyderabad-region-base.json` |
| Project region file | `generic/region.py projects/<slug>.json public/data/layouts/<slug>-region.json` |

`region.py` merges the two ORR carriageways into one closed ring (plus the Gachibowli spur), keeps the RRR
only where its alignment is mapped on OpenStreetMap (no hand-drawn arcs), and asks the public OSRM
router for the driving route to every landmark (cached in `projects/<slug>/routes.json`; pass
`--refresh-routes` to ask again). Landmarks live in the `region` block of the project config, usually
the brochure's location highlights; each has a `src` note saying how its position was checked
(OpenStreetMap, Overture Maps places or satellite imagery).

Plots the tracing cannot close (dash-dot site boundaries, labels the reader misses) are listed with
hand-measured corners in `projects/<slug>/fixes.json`, each checked against the printed plot size.
`tests/layout3d-data.test.mjs` checks every project: numbers 1…N complete and unique, each number inside
its plot, printed sizes consistent with drawn areas.

Arudra Exotica is built from its layout image (a 3308 x 2339 raster; the plot labels are circles split by a
slanted divider, number above and area below, turned to each plot's angle). Text recognition reads only ~60% of
them reliably, so every label was read by eye from enlarged crops and stored in `projects/arudra/ocr_verified.json`
(extract with `--ocr-cache arudra/ocr_verified.json --keep-sizes`; the automatic reading agrees with it on all
146 labels it could read). Plot 4 sits in a tree's shadow and uses a hand-measured outline
(`projects/arudra/fixes.json`, `"override": true`). Its georeference was fitted to zoom-18 satellite imagery (measurement only, never shipped): scale from the
printed plot areas, rotation -31.25 deg (the drawing's plot/road grid and its compass both sit at 31 deg), position
by aligning the layout roads with the graded roads of the two built blocks. The site is only partly built in that
image, so expect about +-15 m. The brochure is a schematic illustration, so the large corner / mortgage plots are drawn
up to ~25% over their printed size. Regional views (`arudra-region.json`) use the brochure's Location Highlights
(Timmapur station, Statue of Equality / JIMS, Kanha Santhivanam, P&G / J&J, NATCO / LV Prasad, Symbiosis, TISS, ORR
Exit 16, airport); Microsoft and the proposed metro station have no verified position and are not drawn. The RRR's southern half is not mapped on OpenStreetMap, so `region.southIndicative` in the project config adds a dashed, clearly labelled indicative arc joined to both ends of the mapped section. Arudra also sets `satelliteGround: true`: Esri World Imagery tiles are draped on the ground from the geo reference (`components/3d/layout/satellite.ts`; set `NEXT_PUBLIC_ARCGIS_API_KEY` to use Esri's service with a key; the viewer shows the imagery credit).

Collaborate County is a vector PDF whose labels are stacked number-over-size text: `extract_vector.py --stacked`
pairs them, traces plots from the dark boundary strokes (ignoring the hatching inside the mortgage blocks) and takes
hand-measured outlines for plots 50, 51 and 55 from `projects/collaborate-county/fixes.json`. Plot 1 is split into
1A / 1B (letter glyphs are added in `build.py`). No map pin was supplied, so the georef was fitted by eye on z17
satellite imagery (scale from printed areas, north up per the compass, position from the graded site beside the
Hayathabad road; about +-20 m). The layout's own roads are the drawing's grey road fills traced exactly (`roadsExact`), so every junction and width is as drawn; four road ends stop at the south edge, so `roadConnectors` adds a 13 m connecting road there (marked as not in the approved drawing). Surrounding roads use one width (`contextRoadWidthM`), with the highway matched to the drawn 100' road (`contextRoadWidthsM`). The SEZ landmarks are the
village centres of Chandanvelly, Hayathabad and Seetarampur; Esha Foundation has no verified position and is not drawn.

RRR: `data/rrr_official.json` holds the proposed 100 m wide alignment from HMDA's G.O.Ms.No.19 (19 Jan 2026): the
annexure is a scanned table of centre-line coordinates every 100 m (northern ~153 km, southern ~201 km), read with
OCR, spike-checked and simplified to 40 m; the two parts stop ~2.5 km short of each other at both ends and those gaps
are joined with straight lines. A project config opts in with `region.rrrFile`; `region.py` then also records the
distance to the alignment and whether the project lies inside the loop. Vian Valley's hand-built region file carries the
same alignment. All four projects (Vian Valley, Arudra, RPL, Collaborate County) lie inside the loop.

Not built yet: Vaibhav County (only the first and last plot of each row is numbered on the drawing).
