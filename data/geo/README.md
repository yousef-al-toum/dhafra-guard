# OpenStreetMap extracts

`al-mirfa-osm.geojson`, `ruwais-osm.geojson` and `sir-bani-yas-osm.geojson` are extracts from OpenStreetMap,
pulled through the Overpass API on 2026-12-13.

(c) OpenStreetMap contributors. Data available under the Open Database License (ODbL 1.0):
https://www.openstreetmap.org/copyright

Contents: coastline, water, mangrove and wetland, beach, sand and scrub areas, nature reserves, place names, main
roads (plus residential and service roads for Al Mirfa), piers, breakwaters and marinas. Geometry is clipped to each
file's `bbox`, relations are kept as member lines, and coordinates are rounded to 5 decimals.
Each file carries its own `attribution`, `license`, `source`, `bbox` and `retrieved` fields.

Keep the attribution visible on any map that shows this data, and share changes to the data under ODbL.
Full source and licence details are in `assets/media/open/MANIFEST.json`.

- `al-mirfa-buildings.json`: building footprints around Al Mirfa for the 3D flight view. OpenStreetMap contributors (ODbL) and Microsoft Global ML Building Footprints (ODbL). Heights are estimated unless tagged in OpenStreetMap.
