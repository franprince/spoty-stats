# World map data

Source: Natural Earth, public domain.
Terms: https://www.naturalearthdata.com/about/terms-of-use/
Mirror: https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
Retrieved 2026-09-27. Verified Git blob SHA-1 values:

- ne_110m_admin_0_countries.geojson: 1e6ab74c7042f97013be69ceec798be8e1aff27d
- ne_10m_admin_0_countries.geojson: 5ebc66e25fc1af01edaebe9375c546655e04cf1e

The outline uses the 1:110m country polygons. Country label locations and names
come from the 1:10m dataset, keyed by ISO_A2_EH when supplied. Each point uses
Natural Earth's LABEL_X/LABEL_Y, not an inferred artist location. Records without
a two-letter code are excluded. A listed country with no map point must remain
available in the ranking and must not be silently removed from totals.

Projection: x = (longitude + 180) * 2, y = (90 - latitude) * 2, on a 720 by 360
canvas. Coordinates are rounded to one decimal place, adjacent duplicate outline
vertices are removed, polygon rings are preserved. The display is a statistical
world overview; tiny territories can be represented by their label point even
when the simplified outline omits them. Boundary depictions follow the source.
