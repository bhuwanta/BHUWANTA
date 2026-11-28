#!/usr/bin/env bash
# Refresh the OpenStreetMap extracts used for the 3D context (© OpenStreetMap contributors, ODbL).
#   fetch_osm.sh          Shabad (Vian Valley) surroundings        -> data/shabad_osm.json
#   fetch_osm.sh --rings  ORR and Regional Ring Road ways          -> data/hyderabad_rings_osm.json
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "--rings" ]; then
  Q='[out:json][timeout:300];(way["ref"~"^ORR"](16.9,77.9,17.9,79.0);way["name"~"Regional Ring Road"](16.5,77.6,18.2,79.4););out geom tags;'
  curl -sf --max-time 320 -A "layout-3d-context/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o data/hyderabad_rings_osm.json
  echo "saved data/hyderabad_rings_osm.json"
  exit 0
fi
BBOX="17.105,78.075,17.215,78.215"
Q="[out:json][timeout:120];(way[\"highway\"]($BBOX);way[\"waterway\"]($BBOX);way[\"natural\"=\"water\"]($BBOX);relation[\"natural\"=\"water\"]($BBOX);way[\"landuse\"]($BBOX);way[\"leisure\"]($BBOX);way[\"railway\"]($BBOX);node[\"place\"](17.05,78.0,17.27,78.3);nwr[\"amenity\"~\"college|university|school|hospital|townhall\"]($BBOX);way[\"building\"]($BBOX););out geom tags;"
curl -sf --max-time 180 -A "layout-3d-context/1.0" --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o data/shabad_osm.json
echo "saved data/shabad_osm.json"
