# Bake Madeira and São Miguel (Azores) for the flights from Lisbon airport. Each island is placed in the
# game's ocean west of the Lisbon box (not at its real spot 1000 km away, so floats stay precise):
#   isl_<key>.bin  LXI1: grid nx, nz, res, x0, z0 (world metres), heights int16 dm, then n buildings
#                  (float32 x, z, w, d, rot, h) and a uint8 kind each (1 = pitched roof)
#   isl_<key>.jpg  ground colours (terrain, towns, roads, lakes, beaches) over the same extent
#   islands.json   per island: extent, towns and the airport, in world metres
# usage: python3 -I islands.py <rawdir with madeira/ azores/> <outdir>
import io, json, math, os, struct, sys, urllib.request
import numpy as np
import pyarrow.parquet as pq
from shapely import wkb
from PIL import Image, ImageDraw, ImageFilter

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
RES, TEX = 30, 12  # height grid and ground texture, metres per sample / pixel
ISLANDS = [
    dict(key="madeira", name="Madeira", bbox=(-17.30, 32.60, -16.62, 32.90), centre=(-84000, -21000),
         airport=dict(name="Aeroporto da Madeira", lat=32.6942, lon=-16.7745, hdg=48),
         towns=[("Funchal", 32.6500, -16.9083), ("Câmara de Lobos", 32.6489, -16.9775), ("Machico", 32.7167, -16.7667),
                ("Santa Cruz", 32.6886, -16.7925), ("Ribeira Brava", 32.6733, -17.0636), ("Calheta", 32.7194, -17.1772),
                ("Porto Moniz", 32.8667, -17.1667), ("São Vicente", 32.7967, -17.0436), ("Santana", 32.8000, -16.8833),
                ("Pico do Arieiro", 32.7356, -16.9289), ("Pico Ruivo", 32.7590, -16.9420), ("Caniço", 32.6500, -16.8500),
                ("Ponta do Sol", 32.6800, -17.1000), ("Porto da Cruz", 32.7700, -16.8270)]),
    dict(key="azores", name="Açores · São Miguel", bbox=(-25.89, 37.68, -25.10, 37.93), centre=(-84000, 16500),
         airport=dict(name="Aeroporto de Ponta Delgada", lat=37.7412, lon=-25.6979, hdg=116),
         towns=[("Ponta Delgada", 37.7412, -25.6756), ("Ribeira Grande", 37.8217, -25.5225), ("Lagoa", 37.7450, -25.5700),
                ("Vila Franca do Campo", 37.7167, -25.4333), ("Furnas", 37.7720, -25.3110), ("Povoação", 37.7469, -25.2453),
                ("Nordeste", 37.8317, -25.1453), ("Sete Cidades", 37.8650, -25.7920), ("Lagoa do Fogo", 37.7650, -25.4750),
                ("Mosteiros", 37.8900, -25.8200), ("Capelas", 37.8333, -25.6833), ("Rabo de Peixe", 37.8000, -25.5833)]),
]

def tile_xy(lat, lon, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

def terrarium(W, S, E, N, cache, Z=13):
    x0, y0 = tile_xy(N, W, Z); x1, y1 = tile_xy(S, E, Z)
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    img = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
    os.makedirs(cache, exist_ok=True)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            p = os.path.join(cache, f"{Z}_{tx}_{ty}.png")
            if not os.path.exists(p):
                for attempt in range(6):
                    try:
                        urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png", p + ".part")
                        os.replace(p + ".part", p); break
                    except Exception:
                        if attempt == 5: raise
            a = np.asarray(Image.open(p).convert("RGB")).astype(np.float32)
            img[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    def sample(lat, lon):  # bilinear, lat/lon arrays of the same shape
        px = np.array([tile_xy(0, l, Z)[0] for l in lon.ravel()]).reshape(lon.shape) - tx0
        py = np.array([tile_xy(l, 0, Z)[1] for l in lat.ravel()]).reshape(lat.shape) - ty0
        px, py = px * 256 - 0.5, py * 256 - 0.5
        i, j = np.clip(np.floor(px).astype(int), 0, img.shape[1] - 2), np.clip(np.floor(py).astype(int), 0, img.shape[0] - 2)
        u, v = np.clip(px - i, 0, 1), np.clip(py - j, 0, 1)
        return (img[j, i] * (1 - u) * (1 - v) + img[j, i + 1] * u * (1 - v) + img[j + 1, i] * (1 - u) * v + img[j + 1, i + 1] * u * v)
    return sample

def load(d, name, cols):
    p = os.path.join(d, name + ".parquet")
    return pq.read_table(p, columns=cols).to_pylist() if os.path.exists(p) else []

meta = []
for I in ISLANDS:
    W, S, E, N = I["bbox"]; lat0, lon0 = (S + N) / 2, (W + E) / 2
    M_LAT = 110950.0; M_LON = 111320.0 * math.cos(math.radians(lat0))
    cx, cz = I["centre"]
    proj = lambda lat, lon: (cx + (lon - lon0) * M_LON, cz - (lat - lat0) * M_LAT)
    x0, z0 = proj(N, W); x1, z1 = proj(S, E)
    x0, z0 = math.floor(x0 / RES) * RES, math.floor(z0 / RES) * RES
    nx, nz = int((x1 - x0) / RES) + 2, int((z1 - z0) / RES) + 2
    gx = x0 + np.arange(nx) * RES; gz = z0 + np.arange(nz) * RES
    lon = lon0 + (gx - cx) / M_LON; lat = lat0 - (gz - cz) / M_LAT
    sample = terrarium(W - 0.01, S - 0.01, E + 0.01, N + 0.01, os.path.join(RAW, "terrarium"))
    LON, LAT = np.meshgrid(lon, lat)
    # per-row/col projection is separable: sample along a grid
    h = sample(LAT, LON)
    h = np.maximum(h, -60.0)
    # keep the coast crisp: tiny positive specks in the sea and puddles below 0 on land are noise
    hdm = np.clip(np.round(h * 10), -32000, 32000).astype("<i2")
    print(I["key"], "grid", nx, nz, "h", float(h.min()), float(h.max()), flush=True)

    d = os.path.join(RAW, I["key"])
    # ---- buildings: one oriented box each
    blds = load(d, "buildings__building", ["geometry", "height", "num_floors", "class"])
    rows, kinds = [], []
    for r in blds:
        g = wkb.loads(r["geometry"])
        if g.geom_type not in ("Polygon", "MultiPolygon"): continue
        c = g.centroid
        if not (W < c.x < E and S < c.y < N): continue
        # to local metres
        from shapely.ops import transform
        gm = transform(lambda X, Y, Z=None: (cx + (np.asarray(X) - lon0) * M_LON, cz - (np.asarray(Y) - lat0) * M_LAT), g)
        if gm.area < 12: continue
        obb = gm.minimum_rotated_rectangle
        if obb.geom_type != "Polygon": continue
        cc = list(obb.exterior.coords)[:4]
        e1 = (cc[1][0] - cc[0][0], cc[1][1] - cc[0][1]); e2 = (cc[2][0] - cc[1][0], cc[2][1] - cc[1][1])
        l1, l2 = math.hypot(*e1), math.hypot(*e2)
        hh = r["height"] or ((r["num_floors"] or 0) * 3.1 + 1.2 if r["num_floors"] else 0)
        seed = (hash((round(obb.centroid.x), round(obb.centroid.y))) % 1000) / 1000
        cls = r["class"] or ""
        if not hh: hh = 5.5 + 3.5 * seed if gm.area < 250 else 9 + 9 * seed
        hh = min(max(hh, 3), 90)
        pitched = 1 if (gm.area < 260 and hh < 14) or cls in ("house", "detached", "semidetached_house", "church", "chapel") else 0
        rows.append((obb.centroid.x, obb.centroid.y, l1, l2, -math.atan2(e1[1], e1[0]), hh)); kinds.append(pitched)
    B = np.array(rows, "<f4").reshape(-1, 6); K = np.array(kinds, "u1")
    print(I["key"], "buildings", len(blds), "->", len(B), flush=True)
    with open(os.path.join(OUT, f"isl_{I['key']}.bin"), "wb") as f:
        f.write(struct.pack("<4sIIIff", b"LXI1", nx, nz, RES, x0, z0)); f.write(hdm.tobytes())
        f.write(struct.pack("<I", len(B))); f.write(B.tobytes()); f.write(K.tobytes())

    # ---- ground texture
    tw, th = int((nx - 1) * RES / TEX), int((nz - 1) * RES / TEX)
    hs = np.asarray(Image.fromarray(h.astype(np.float32)).resize((tw, th), Image.BILINEAR))
    gy, gxx = np.gradient(hs, TEX)
    slope = np.hypot(gxx, gy)
    rng = np.random.default_rng(7); noise = np.asarray(Image.fromarray((rng.random((th // 8 + 1, tw // 8 + 1)) * 255).astype("u1")).resize((tw, th), Image.BICUBIC)) / 255.0
    def mix(a, b, t): t = np.clip(t, 0, 1)[..., None]; return a * (1 - t) + b * t
    C = lambda hx: np.array([int(hx[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
    if I["key"] == "madeira":
        low, mid, high, peak = C("#7f9a4e"), C("#3f6a2e"), C("#2d5228"), C("#8a7458")
    else:
        low, mid, high, peak = C("#6fa04a"), C("#5a9040"), C("#2f5c2a"), C("#6f6a55")
    col = mix(low, mid, (hs - 150) / 450)
    col = mix(col, high, (hs - 700) / 500)
    col = mix(col, peak, (hs - 1350) / 300)
    col = mix(col, C("#7d6f5c"), (slope - 0.9) / 0.6)  # cliffs: bare rock
    col = col * (0.88 + 0.24 * noise[..., None])
    col = mix(col, C("#cdbd98"), 1 - hs / 3)  # beaches / shore
    col = mix(col, C("#1d4f63"), (-hs) / 2 + 0.5)  # sea
    img = Image.fromarray(np.clip(col, 0, 255).astype("u1"))
    dr = ImageDraw.Draw(img)
    T = lambda x, z: ((x - x0) / TEX, (z - z0) / TEX)
    toT = lambda lat, lon: T(*proj(lat, lon))
    for r in load(d, "base__land_use", ["geometry", "subtype", "class"]):
        if r["subtype"] not in ("developed", "residential", "urban") and r["class"] not in ("residential", "commercial", "retail", "industrial"): continue
        g = wkb.loads(r["geometry"])
        for p in (g.geoms if g.geom_type == "MultiPolygon" else [g] if g.geom_type == "Polygon" else []):
            pts = [toT(y, x) for x, y in p.exterior.coords]
            if len(pts) > 2: dr.polygon(pts, fill=(168, 160, 140))
    for r in load(d, "base__water", ["geometry", "subtype", "class"]):
        if r["subtype"] in ("ocean", "sea", "physical", "river", "stream", "canal") or r["class"] in ("ocean", "sea", "bay", "strait", "cape", "stream", "river"): continue
        g = wkb.loads(r["geometry"])
        if g.area > 0.002: continue  # ~20 km²: no lake here is that big

        for p in (g.geoms if g.geom_type == "MultiPolygon" else [g] if g.geom_type == "Polygon" else []):
            pts = [toT(y, x) for x, y in p.exterior.coords]
            if len(pts) > 2: dr.polygon(pts, fill=(40, 96, 104))
    for (x, z, w, dd, rot, hh), k in zip(B, K):
        px, pz = T(x, z); s = max(1.0, math.sqrt(w * dd) / TEX / 2)
        dr.rectangle([px - s, pz - s, px + s, pz + s], fill=(222, 214, 200) if not k else (196, 120, 90))
    WID = {"motorway": 5, "trunk": 4, "primary": 3, "secondary": 3, "tertiary": 2, "residential": 2, "unclassified": 2, "living_street": 1, "service": 1}
    segs = load(d, "transportation__segment", ["geometry", "subtype", "class"])
    for wmin in (1, 2, 3, 4, 5):
        for r in segs:
            if r["subtype"] != "road" or WID.get(r["class"], 0) != wmin: continue
            g = wkb.loads(r["geometry"])
            for ln in (g.geoms if g.geom_type == "MultiLineString" else [g]):
                pts = [toT(y, x) for x, y in ln.coords]
                dr.line(pts, fill=(92, 92, 96) if wmin > 1 else (130, 126, 118), width=wmin)
    img = img.filter(ImageFilter.SMOOTH)
    if max(img.size) > 4096: img = img.resize((min(4096, img.size[0]), round(img.size[1] * min(4096, img.size[0]) / img.size[0])), Image.LANCZOS)  # phones' texture limit
    img.save(os.path.join(OUT, f"isl_{I['key']}.jpg"), quality=82)
    ax, az = proj(I["airport"]["lat"], I["airport"]["lon"])
    meta.append(dict(key=I["key"], name=I["name"], x0=x0, z0=z0, x1=x0 + (nx - 1) * RES, z1=z0 + (nz - 1) * RES,
                     airport=dict(name=I["airport"]["name"], x=round(ax, 1), z=round(az, 1), yaw=math.radians(I["airport"]["hdg"])),
                     towns=[[n, *[round(v, 1) for v in proj(la, lo)]] for n, la, lo in I["towns"]]))
    print(I["key"], "texture", tw, th, flush=True)
json.dump(meta, open(os.path.join(OUT, "islands.json"), "w"), ensure_ascii=False, indent=1)
