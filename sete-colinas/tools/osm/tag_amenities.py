# Post-pass: buildings standing inside a named school, university, kindergarten or hospital ground take its class and
# name (OSM often maps the school as an area with unnamed buildings inside). usage: python3 -I tag_amenities.py <rawdir> <bakedir>
import json, math, os, struct, sys
import numpy as np, pyarrow.parquet as pq, shapely
from shapely import wkb
RAW, D = sys.argv[1], sys.argv[2]
LAT0, LON0 = 38.735, -9.16
M_LAT = 111_132.954 - 559.822 * math.cos(2 * math.radians(LAT0)); M_LON = 111_412.84 * math.cos(math.radians(LAT0))
BCLS = ["", "house", "apartments", "residential", "commercial", "retail", "office", "industrial", "warehouse", "church", "cathedral", "chapel",
        "school", "university", "college", "hospital", "public", "civic", "government", "train_station", "transportation", "stadium", "sports_hall",
        "hotel", "garage", "garages", "roof", "service", "monastery", "castle", "kindergarten", "museum", "parking", "terrace", "semidetached_house", "detached"]
CLS = {"school": "school", "kindergarten": "kindergarten", "university": "university", "college": "college", "music_school": "school", "hospital": "hospital", "clinic": "hospital"}
raw = open(os.path.join(D, "buildings.bin"), "rb").read(); n = struct.unpack("<I", raw[4:8])[0]
B = np.frombuffer(raw, "<f4", n * 6, 8).reshape(n, 6)
names = np.frombuffer(raw, "<u2", n, 8 + n * 24).copy(); cls = np.frombuffer(raw, "u1", n, 8 + n * 26).copy()
W = json.load(open(os.path.join(D, "world.json")))
polys, meta = [], []
for r in pq.read_table(os.path.join(RAW, "base__land_use.parquet"), columns=["geometry", "subtype", "class", "names"]).to_pylist():
    if r["class"] not in CLS or r["subtype"] not in ("education", "medical"): continue
    g = wkb.loads(r["geometry"])
    if g.geom_type not in ("Polygon", "MultiPolygon"): continue
    g = shapely.transform(g, lambda c: np.column_stack(((c[:, 0] - LON0) * M_LON, -(c[:, 1] - LAT0) * M_LAT)))
    nm = ((r["names"] or {}).get("primary")) or ""
    polys.append(g); meta.append((CLS[r["class"]], nm))
tree = shapely.STRtree(polys)
pts = shapely.points(B[:, 0], B[:, 1])
bi, pi = tree.query(pts, predicate="within")
name_idx = {}
tagged = 0
for b, p in zip(bi, pi):
    c, nm = meta[p]
    if BCLS[cls[b]] in ("church", "cathedral", "chapel", "stadium", "train_station"): continue
    cls[b] = BCLS.index(c)
    if nm and names[b] == 0xFFFF and len(W["named"]) < 65000:
        if p not in name_idx:
            g = polys[p]; ce = g.representative_point()
            name_idx[p] = len(W["named"]); W["named"].append({"name": nm, "x": round(ce.x, 1), "z": round(ce.y, 1), "h": float(round(B[b, 5], 1)), "area": round(g.area)})
        names[b] = name_idx[p]
    tagged += 1
with open(os.path.join(D, "buildings.bin"), "wb") as f:
    f.write(struct.pack("<4sI", b"LXB1", n)); f.write(B.astype("<f4").tobytes()); f.write(names.astype("<u2").tobytes()); f.write(cls.astype("u1").tobytes())
json.dump(W, open(os.path.join(D, "world.json"), "w"), separators=(",", ":"), ensure_ascii=False)
print("amenity grounds", len(polys), "buildings tagged", tagged, "names", len(name_idx))
