"""Shops, hospitals and police stations from Overture places → public/data/shops.json.
Only positions and a generic kind are kept: no business names or brands reach the game."""
import duckdb, json, math, os
LAT0, LON0 = 38.735, -9.16
M_LAT = 111_132.954 - 559.822 * math.cos(2 * math.radians(LAT0))
M_LON = 111_412.84 * math.cos(math.radians(LAT0))
HALF = 7040
SRC = os.path.join(os.path.dirname(__file__), "raw", "places__place.parquet")
# kind: (overture categories, minimum spacing in metres, cap)
KINDS = {
    "armaria": (["sporting_goods_store"], 1100, 12),
    "roupa": (["fashion_and_apparel_store"], 750, 18),
    "pastelaria": (["cafe"], 480, 36),
    "farmacia": (["pharmacy_and_drug_store"], 650, 22),
    "hospital": (["hospital"], 1500, 10),
    "policia": (["police_station"], 1000, 16),
}
con = duckdb.connect()
out = []
for kind, (cats, spacing, cap) in KINDS.items():

    try:
        con.execute("INSTALL spatial; LOAD spatial;")
        rows = con.execute(f"""select ST_X(ST_GeomFromWKB(geometry)), ST_Y(ST_GeomFromWKB(geometry)), confidence
            from '{SRC}' where basic_category in ({",".join("'" + c + "'" for c in cats)}) order by confidence desc""").fetchall()
    except Exception:
        import shapely.wkb
        raw = con.execute(f"""select geometry, confidence from '{SRC}' where basic_category in ({",".join("'" + c + "'" for c in cats)}) order by confidence desc""").fetchall()
        rows = [(g.x, g.y, c) for g, c in ((shapely.wkb.loads(bytes(r[0])), r[1]) for r in raw)]
    picked = []
    for lon, lat, conf in rows:
        x, z = (lon - LON0) * M_LON, -(lat - LAT0) * M_LAT
        if abs(x) > HALF - 200 or abs(z) > HALF - 200:
            continue
        if any(math.dist((x, z), p) < spacing for p in picked):
            continue
        picked.append((x, z))
        if len(picked) >= cap:
            break
    out += [{"k": kind, "x": round(x, 1), "z": round(z, 1)} for x, z in picked]
    print(kind, len(picked))
json.dump(out, open(os.path.join(os.path.dirname(__file__), "..", "..", "public", "data", "shops.json"), "w"), separators=(",", ":"))
