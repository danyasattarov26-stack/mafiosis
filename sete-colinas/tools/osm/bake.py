# Bake real Lisbon (Overture Maps / OpenStreetMap + Terrarium elevation) into compact game data.
# usage: python3 -I bake.py <rawdir> <outdir>
# Coordinates: x east, z south, metres from 38.735 N 9.16 W. Outputs:
#   height.bin    Int16 decimetres, 10 m grid, river carved, quays raised
#   ground.png    5 m/px ground codes (water, parks, forest, sand, pitch, plaza, airport...)
#   parish.png    40 m/px parish index (world.json parishes)
#   roads.json    road graph (nodes with optional deck heights, edges with kind/width/flags/name)
#   buildings.bin oriented boxes from real footprints (L/U shapes split into several boxes)
#   world.json    parishes, neighbourhood labels, metro stations, landmarks, airport, tram 28, rails, piers, lamps, signals
import json, math, os, sys, struct, hashlib, heapq, collections
import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely import wkb
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box
from shapely.ops import substring
from shapely import affinity
from PIL import Image, ImageDraw
from scipy import ndimage

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
LAT0, LON0 = 38.735, -9.16
X0, Z0, WW, DD = -29120, -42240, 54720, 68160
X1, Z1 = X0 + WW, Z0 + DD
inside = lambda x, z: X0 < x < X1 and Z0 < z < Z1
M_LAT = 111_132.954 - 559.822 * math.cos(2 * math.radians(LAT0))
M_LON = 111_412.84 * math.cos(math.radians(LAT0))

def proj_coords(coords):
    a = np.asarray(coords, dtype=np.float64)
    return np.column_stack(((a[:, 0] - LON0) * M_LON, -(a[:, 1] - LAT0) * M_LAT))

def P(g):
    """project a shapely geometry (lon/lat) to local metres"""
    return shapely.transform(g, lambda c: proj_coords(c))

def load(name, cols=None):
    return pq.read_table(os.path.join(RAW, name + ".parquet"), columns=cols).to_pylist()

def nm(r):
    n = r.get("names")
    return (n or {}).get("primary") if n else None

H = lambda s: int(hashlib.md5(s.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
WORLD = box(X0, Z0, X1, Z1)

# ---------------------------------------------------------------- ground raster
GRES = 10
GNX, GNZ = WW // GRES, DD // GRES
ground = Image.new("L", (GNX, GNZ), 0)
gd = ImageDraw.Draw(ground)
def gpx(c):
    return [((x - X0) / GRES, (z - Z0) / GRES) for x, z in c]
def fill(geom, code):
    if geom.is_empty: return
    if isinstance(geom, (MultiPolygon,)) or geom.geom_type == "GeometryCollection":
        for g in geom.geoms: fill(g, code)
        return
    if geom.geom_type != "Polygon": return
    gd.polygon(gpx(geom.exterior.coords), fill=code)
    for hole in geom.interiors: gd.polygon(gpx(hole.coords), fill=0)

G_WATER, G_PARK, G_FOREST, G_SAND, G_PITCH, G_PLAZA, G_AIRPAVE, G_FARM, G_CEMETERY, G_INDUSTRIAL, G_AIRGRASS = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
LAND_CODE = {"forest": G_FOREST, "wood": G_FOREST, "tree": G_FOREST, "scrub": G_PARK, "grass": G_PARK, "grassland": G_PARK, "meadow": G_FARM, "heath": G_PARK,
             "sand": G_SAND, "beach": G_SAND, "dune": G_SAND, "shingle": G_SAND, "wetland": G_PARK, "rock": G_INDUSTRIAL, "bare_rock": G_INDUSTRIAL}
USE_CODE = {("park", None): G_PARK, ("managed", "grass"): G_PARK, ("horticulture", None): G_PARK, ("recreation", "pitch"): G_PITCH, ("recreation", "track"): G_PITCH,
            ("recreation", "playground"): G_PLAZA, ("pedestrian", None): G_PLAZA, ("cemetery", None): G_CEMETERY, ("agriculture", None): G_FARM,
            ("developed", "industrial"): G_INDUSTRIAL, ("transportation", "railway"): G_INDUSTRIAL, ("golf", None): G_PARK, ("recreation", "recreation_ground"): G_PARK,
            ("construction", None): G_INDUSTRIAL, ("military", None): G_INDUSTRIAL, ("landfill", None): G_INDUSTRIAL}
def poly_of(r):
    g = wkb.loads(r["geometry"])
    if g.geom_type not in ("Polygon", "MultiPolygon"): return None
    return P(g).intersection(WORLD)

for r in load("base__land", ["geometry", "subtype", "class"]):
    code = LAND_CODE.get(r["class"]) or LAND_CODE.get(r["subtype"])
    if not code: continue
    g = poly_of(r)
    if g is not None: fill(g, code)
uses = load("base__land_use", ["geometry", "subtype", "class", "names"])
uses.sort(key=lambda r: 0 if r["subtype"] in ("park", "golf", "protected", "agriculture", "developed", "military") else 1)
for r in uses:
    code = USE_CODE.get((r["subtype"], r["class"])) or USE_CODE.get((r["subtype"], None))
    if not code: continue
    g = poly_of(r)
    if g is not None: fill(g, code)

# beaches and dunes on top of parks and nature reserves
for r in load("base__land", ["geometry", "subtype", "class"]):
    if r["class"] in ("beach", "sand", "dune", "shingle"):
        g = poly_of(r)
        if g is not None: fill(g, G_SAND)

# water: rivers, the estuary, lakes (not pools or fountains)
water_polys = []
for r in load("base__water", ["geometry", "subtype", "class", "is_intermittent"]):
    if r["subtype"] in ("human_made", "physical", "spring") or r["class"] in ("swimming_pool", "reflecting_pool", "fountain", "wastewater"): continue
    g = poly_of(r)
    if g is None or g.is_empty: continue
    if r["subtype"] in ("pond", "reservoir") and g.area < 1500: continue
    water_polys.append(g)
    fill(g, G_WATER)

# airport
infra = load("base__infrastructure", ["geometry", "subtype", "class", "names", "height"])
runways, aprons, taxiways, helipads = [], [], [], []
for r in infra:
    if r["subtype"] != "airport": continue
    g = P(wkb.loads(r["geometry"]))
    if r["class"] == "runway": runways.append(g)
    elif r["class"] == "apron": aprons.append(g)
    elif r["class"] == "taxiway": taxiways.append(g)
    elif r["class"] == "helipad": helipads.append(g)
for g in aprons: fill(g.buffer(0) if g.geom_type != "LineString" else g.buffer(10), G_AIRPAVE)
for g in taxiways: fill(g.buffer(11) if g.geom_type == "LineString" else g, G_AIRPAVE)
for g in runways: fill(g.buffer(23) if g.geom_type == "LineString" else g, G_AIRPAVE)
g_arr = np.array(ground, dtype=np.uint8)
print("ground codes", np.bincount(g_arr.ravel(), minlength=12), flush=True)

# ---------------------------------------------------------------- height: carve water, raise quays
hdr = open(os.path.join(RAW, "height_raw.bin"), "rb").read()
magic, HNX, HNZ, HRES, HX0, HZ0 = struct.unpack("<4sIIIii", hdr[:24])
assert (HX0, HZ0) == (X0, Z0)
h = np.frombuffer(hdr[24:], dtype="<i2").reshape(HNZ, HNX).astype(np.float32) / 10
# water mask on the 10 m grid (sample ground at grid points)
gi = np.clip(((np.arange(HNX) * HRES) / GRES).astype(int), 0, GNX - 1)
gj = np.clip(((np.arange(HNZ) * HRES) / GRES).astype(int), 0, GNZ - 1)
water10 = g_arr[np.ix_(gj, gi)] == G_WATER
water10 = ndimage.binary_opening(water10, iterations=1)
dist_in = ndimage.distance_transform_edt(water10) * HRES      # metres from the shore, in water
dist_out = ndimage.distance_transform_edt(~water10) * HRES    # metres from the water, on land
depth = -1.2 - np.minimum(14, dist_in * 0.06)
h = np.where(water10, np.minimum(h, depth), h)
# quay walls: land right at the river is at least 1.8 m, blending into the DEM over 60 m
quay = np.clip(1 - (dist_out - HRES) / 60, 0, 1)
h = np.where(~water10, np.maximum(h, 1.8 * quay + h * (1 - quay)), h)
h = np.where(~water10 & (dist_out <= 20), np.maximum(h, 1.8), h)
# low land outside the water polygons (DEM noise) stays above the river
h = np.where(~water10, np.maximum(h, 0.8), h)
# flatten the airfield (runways, taxiways, aprons): smooth heavily there
air10 = g_arr[np.ix_(gj, gi)] == G_AIRPAVE
if air10.any():
    hs = ndimage.uniform_filter(h, size=13)
    w = ndimage.uniform_filter(air10.astype(np.float32), size=5)
    h = h * (1 - w) + hs * w
with open(os.path.join(OUT, "height.bin"), "wb") as f:
    f.write(struct.pack("<4sIIIii", b"LXH2", HNX, HNZ, HRES, X0, Z0))
    f.write(np.clip(np.round(h * 10), -32000, 32000).astype("<i2").tobytes())
def height_at(x, z):
    fx, fz = (x - X0) / HRES, (z - Z0) / HRES
    i, j = int(min(max(math.floor(fx), 0), HNX - 2)), int(min(max(math.floor(fz), 0), HNZ - 2))
    u, v = min(max(fx - i, 0), 1), min(max(fz - j, 0), 1)
    return float(h[j, i] * (1 - u) * (1 - v) + h[j, i + 1] * u * (1 - v) + h[j + 1, i] * (1 - u) * v + h[j + 1, i + 1] * u * v)
print("height done", h.min(), h.max(), flush=True)

# ---------------------------------------------------------------- parishes & neighbourhoods
divs = load("divisions__division_area", ["geometry", "subtype", "names"])
parishes, labels = [], []
for r in divs:
    n = nm(r)
    if not n: continue
    g = poly_of(r)
    if g is None or g.is_empty: continue
    if r["subtype"] == "locality":
        parishes.append((n, g))
    if r["subtype"] in ("locality", "macrohood", "neighborhood") and g.area > 60000:
        c = g.representative_point()
        labels.append({"name": n, "x": round(c.x), "z": round(c.y), "rank": 0 if r["subtype"] == "locality" else 1 if r["subtype"] == "macrohood" else 2})
parishes.sort(key=lambda p: -p[1].area)
PRES = 40
PNX, PNZ = WW // PRES, DD // PRES
pimg = Image.new("L", (PNX, PNZ), 0)
pd = ImageDraw.Draw(pimg)
for k, (n, g) in enumerate(parishes):
    for poly in (g.geoms if g.geom_type == "MultiPolygon" else [g]):
        if poly.geom_type != "Polygon": continue
        pd.polygon([((x - X0) / PRES, (z - Z0) / PRES) for x, z in poly.exterior.coords], fill=k + 1)
# water overrides: the river is its own "parish" (index 255)
wsmall = np.array(Image.fromarray((g_arr == G_WATER).astype(np.uint8) * 255).resize((PNX, PNZ), Image.BILINEAR)) > 160
parr = np.array(pimg); parr[wsmall] = 255
Image.fromarray(parr).save(os.path.join(OUT, "parish.png"), optimize=True)
Image.fromarray(g_arr).save(os.path.join(OUT, "ground.png"), optimize=True)
print("parishes", [p[0] for p in parishes], flush=True)

# ---------------------------------------------------------------- roads
KIND = {"motorway": ("motorway", 11), "trunk": ("motorway", 10), "primary": ("avenue", 9.5), "secondary": ("avenue", 8.5),
        "tertiary": ("street", 7.5), "residential": ("street", 6.5), "unclassified": ("street", 6.5), "living_street": ("street", 6),
        "unknown": ("street", 6), "service": ("alley", 4.5), "pedestrian": ("pedestrian", 7), "track": ("dirt", 4), "footway": ("foot", 2.5),
        "steps": ("foot", 2.5), "path": ("foot", 2), "cycleway": ("foot", 2.5)}
segs = load("transportation__segment", ["geometry", "subtype", "class", "names", "road_flags", "access_restrictions"])
nodes, node_id = [], {}
edges = {}
names, name_id = [], {}
foot_lines, rails, trams, funiculars = [], [], [], []
def nid(x, z):
    k = (round(x * 4), round(z * 4))
    i = node_id.get(k)
    if i is None:
        i = node_id[k] = len(nodes)
        nodes.append([x, z])
    return i
def flag_ranges(r, flag):
    out = []
    for f in r.get("road_flags") or []:
        if flag in (f.get("values") or []):
            out.append(tuple(f["between"]) if f.get("between") else (0.0, 1.0))
    return out
def oneway(r):
    for a in r.get("access_restrictions") or []:
        w = a.get("when") or {}
        if a.get("access_type") == "denied" and w.get("heading") == "backward" and not w.get("mode") and not w.get("using"):
            return True
    return False
def pieces(line, r):
    """cut a segment at its bridge / tunnel ranges -> [(geom, 'bridge'|'tunnel'|None)]"""
    cuts = {0.0, 1.0}
    rng = [(a, b, "bridge") for a, b in flag_ranges(r, "is_bridge")] + [(a, b, "tunnel") for a, b in flag_ranges(r, "is_tunnel")]
    for a, b, _ in rng: cuts.update((a, b))
    cuts = sorted(cuts)
    out = []
    for a, b in zip(cuts, cuts[1:]):
        if b - a < 1e-6: continue
        m = (a + b) / 2
        tag = next((t for x, y, t in rng if x <= m <= y), None)
        g = substring(line, a, b, normalized=True)
        if g.geom_type == "LineString" and g.length > 0.3: out.append((g, tag))
    return out
for r in segs:
    g = P(wkb.loads(r["geometry"]))
    if g.geom_type != "LineString": continue
    if not WORLD.contains(g):
        g = g.intersection(box(X0 + 5, Z0 + 5, X1 - 5, Z1 - 5))
        if g.geom_type == "MultiLineString": g = max(g.geoms, key=lambda q: q.length)
        if g.geom_type != "LineString" or g.length < 1: continue
    if r["subtype"] == "rail":
        for piece, tag in pieces(g, r):
            if tag == "tunnel": continue
            c = [[round(x, 1), round(z, 1)] for x, z in piece.simplify(1.0).coords]
            if r["class"] == "tram": trams.append(c)
            elif r["class"] == "funicular": funiculars.append(c)
            elif r["class"] in ("standard_gauge", "light_rail", "unknown") : rails.append({"pts": c, "bridge": tag == "bridge"})
        continue
    if r["subtype"] != "road" or r["class"] not in KIND: continue
    kind, width = KIND[r["class"]]
    name = nm(r)
    if kind == "foot":
        for piece, tag in pieces(g, r):
            if tag != "tunnel": foot_lines.append([[round(x, 1), round(z, 1)] for x, z in piece.simplify(1.0).coords])
        continue
    ni = -1
    if name:
        ni = name_id.get(name)
        if ni is None: ni = name_id[name] = len(names); names.append(name)
    ow = oneway(r)
    for piece, tag in pieces(g, r):
        if tag == "tunnel": continue
        pts = list(piece.simplify(0.8).coords)
        ids = [nid(x, z) for x, z in pts]
        for a, b in zip(ids, ids[1:]):
            if a == b: continue
            key = (min(a, b), max(a, b))
            if key in edges: continue
            edges[key] = [a, b, kind, width, (1 if tag == "bridge" else 0) | (2 if ow else 0), ni]
print("roads", len(nodes), "nodes", len(edges), "edges", flush=True)

# deck heights along bridges: interpolate between the ground at each bridge chain's ends
adj = collections.defaultdict(list)
for (a, b), e in edges.items():
    L = math.dist(nodes[a], nodes[b])
    adj[a].append((b, L, bool(e[4] & 1)))
    adj[b].append((a, L, bool(e[4] & 1)))
node_y = {}
bridge_nodes = {n for (a, b), e in edges.items() if e[4] & 1 for n in (a, b)}
seen = set()
for start in bridge_nodes:
    if start in seen: continue
    comp, stack = [], [start]
    seen.add(start)
    while stack:
        n = stack.pop(); comp.append(n)
        for m, _, br in adj[n]:
            if br and m not in seen: seen.add(m); stack.append(m)
    ends = [n for n in comp if any(not br for _, _, br in adj[n]) or sum(1 for _, _, br in adj[n] if br) == 1]
    if not ends: ends = comp[:1]
    # multi-source dijkstra keeping the two nearest distinct ends
    best = {n: [] for n in comp}
    for e0 in ends:
        dist = {e0: 0.0}; pq_ = [(0.0, e0)]
        while pq_:
            d, n = heapq.heappop(pq_)
            if d > dist.get(n, 1e18): continue
            for m, L, br in adj[n]:
                if not br: continue
                nd = d + L
                if nd < dist.get(m, 1e18): dist[m] = nd; heapq.heappush(pq_, (nd, m))
        for n, d in dist.items(): best[n].append((d, e0))
    for n in comp:
        b2 = sorted(best[n])[:2]
        hy = [max(height_at(*nodes[e]), 0.5) for _, e in b2]
        if len(b2) == 1: y = hy[0]
        else:
            (d1, _), (d2, _) = b2
            y = (hy[0] * d2 + hy[1] * d1) / max(1e-6, d1 + d2)
        ground_y = height_at(*nodes[n])
        y = max(y, ground_y + (0.4 if ground_y > 0.5 else 0))
        # long river crossings: a sagging arch would sink; keep ship clearance
        if ground_y < 0 and len(comp) > 40: y = max(y, 60)
        node_y[n] = round(y, 2)
print("bridge nodes", len(node_y), flush=True)

# traffic signals snap to the nearest junction
signal_pts = [P(wkb.loads(r["geometry"])) for r in infra if r["class"] == "traffic_signals"]
grid = collections.defaultdict(list)
for i, (x, z) in enumerate(nodes):
    grid[(int(x // 30), int(z // 30))].append(i)
deg = collections.Counter()
for a, b in edges: deg[a] += 1; deg[b] += 1
lights = set()
for p in signal_pts:
    best, bd = None, 25.0
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            for i in grid.get((int(p.x // 30) + di, int(p.y // 30) + dj), []):
                if deg[i] < 3: continue
                d = math.hypot(nodes[i][0] - p.x, nodes[i][1] - p.y)
                if d < bd: bd, best = d, i
    if best is not None: lights.add(best)
roads = {
    "nodes": [v for n in nodes for v in (round(n[0], 2), round(n[1], 2))],
    "deck": {str(k): v for k, v in node_y.items()},
    "lights": sorted(lights),
    "kinds": ["motorway", "avenue", "street", "alley", "dirt", "pedestrian"],
    "edges": [],
    "names": names,
    "foot": foot_lines,
}
kidx = {k: i for i, k in enumerate(roads["kinds"])}
for e in edges.values():
    roads["edges"] += [e[0], e[1], kidx[e[2]], int(e[3] * 10), e[4], e[5]]
json.dump(roads, open(os.path.join(OUT, "roads.json"), "w"), separators=(",", ":"))
print("lights", len(lights), flush=True)

# ---------------------------------------------------------------- buildings
BCLS = ["", "house", "apartments", "residential", "commercial", "retail", "office", "industrial", "warehouse", "church", "cathedral", "chapel",
        "school", "university", "college", "hospital", "public", "civic", "government", "train_station", "transportation", "stadium", "sports_hall",
        "hotel", "garage", "garages", "roof", "service", "monastery", "castle", "kindergarten", "museum", "parking", "terrace", "semidetached_house", "detached"]
bidx = {c: i for i, c in enumerate(BCLS)}
parish_of = lambda x, z: parr[min(PNZ - 1, max(0, int((z - Z0) / PRES))), min(PNX - 1, max(0, int((x - X0) / PRES)))]
HISTORIC = {"Santa Maria Maior", "São Vicente", "Misericórdia", "Estrela", "Santo António"}
def boxes_of(poly, depth=0):
    if poly.is_empty or poly.area < 6: return []
    if poly.geom_type == "MultiPolygon":
        return [b for p in poly.geoms for b in boxes_of(p, depth)]
    if poly.geom_type != "Polygon": return []
    obb = poly.minimum_rotated_rectangle
    if obb.geom_type != "Polygon": return []
    c = list(obb.exterior.coords)[:4]
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    fillr = poly.area / max(obb.area, 1e-6)
    if fillr < 0.75 and max(l1, l2) > 10 and depth < 3:
        # split across the long axis and recurse
        ax = e1 if l1 >= l2 else e2
        cx, cz = obb.centroid.x, obb.centroid.y
        ang = math.atan2(ax[1], ax[0])
        big = max(l1, l2) + 10
        half1 = affinity.rotate(box(-big, -big, 0, big), ang, origin=(0, 0), use_radians=True)
        half2 = affinity.rotate(box(0, -big, big, big), ang, origin=(0, 0), use_radians=True)
        half1 = affinity.translate(half1, cx, cz); half2 = affinity.translate(half2, cx, cz)
        return boxes_of(poly.intersection(half1), depth + 1) + boxes_of(poly.intersection(half2), depth + 1)
    # w along e1, d along e2; three's rotation.y = rot maps local +x to (cos rot, -sin rot)
    rot = -math.atan2(e1[1], e1[0])
    return [(obb.centroid.x, obb.centroid.y, l1, l2, rot)]
blds = load("buildings__building", ["geometry", "height", "num_floors", "class", "names", "min_height"])
out = []
named = []
for r in blds:
    g = wkb.loads(r["geometry"])
    if g.geom_type not in ("Polygon", "MultiPolygon"): continue
    g = P(g)
    if not WORLD.contains(g.centroid): continue
    g = g.buffer(0)
    area = g.area
    if area < 8: continue
    cx, cz = g.centroid.x, g.centroid.y
    if g_arr[min(GNZ - 1, int((cz - Z0) / GRES)), min(GNX - 1, int((cx - X0) / GRES))] == G_WATER and area < 400: continue
    hh = r["height"]
    if not hh and r["num_floors"]: hh = r["num_floors"] * 3.2 + 1.5
    seed = H(f"{cx:.1f},{cz:.1f}")
    if not hh:
        p = parish_of(cx, cz)
        pname = parishes[p - 1][0] if 0 < p <= len(parishes) else ""
        cls = r["class"] or ""
        if cls in ("house", "detached", "semidetached_house", "garage", "garages", "roof", "shed", "hut", "kiosk"): hh = 4 + 4 * seed if cls in ("garage", "garages", "roof", "shed", "hut", "kiosk") else 7 + 3 * seed
        elif area < 45: hh = 5 + 5 * seed
        elif pname in HISTORIC: hh = 11 + 9 * seed
        elif area > 2500: hh = 12 + 14 * seed
        else: hh = 13 + 13 * seed
    hh = float(min(max(hh, 3), 160))
    cls = bidx.get(r["class"] or "", 0)
    n = nm(r)
    parts = boxes_of(g)[:14]
    for (x, z, w, d, rot) in parts:
        out.append((x, z, w, d, rot, hh, cls, len(named) if n else 0xFFFF))
    if n: named.append({"name": n, "x": round(cx, 1), "z": round(cz, 1), "h": round(hh, 1), "area": round(area)})
arr = np.array([(o[0], o[1], o[2], o[3], o[4], o[5]) for o in out], dtype="<f4")
cls_arr = np.array([o[6] for o in out], dtype="u1")
name_arr = np.array([o[7] for o in out], dtype="<u2")
with open(os.path.join(OUT, "buildings.bin"), "wb") as f:
    f.write(struct.pack("<4sI", b"LXB1", len(out)))
    f.write(arr.tobytes()); f.write(name_arr.tobytes()); f.write(cls_arr.tobytes())
print("buildings", len(blds), "->", len(out), "boxes", flush=True)

# ---------------------------------------------------------------- places: metro, landmarks, airport, tram 28
places = load("places__place", ["geometry", "names", "basic_category", "confidence"])
def pt(r):
    g = P(wkb.loads(r["geometry"]))
    c = g.centroid if g.geom_type != "Point" else g
    return round(c.x, 1), round(c.y, 1)
stations = []
for r in infra:
    if r["class"] == "subway_station" and nm(r):
        x, z = pt(r)
        if inside(x, z): stations.append({"name": nm(r), "x": x, "z": z})
LANDMARKS = {
    "belem_tower": ["Torre de Belém"], "jeronimos": ["Mosteiro dos Jerónimos"], "padrao": ["Padrão dos Descobrimentos"],
    "arco": ["Arco da Rua Augusta"], "castelo": ["Castelo de São Jorge"], "cristo_rei": ["Santuário Nacional de Cristo Rei", "Cristo Rei"],
    "oceanario": ["Oceanário de Lisboa"], "alvalade": ["Estádio José Alvalade"], "luz": ["Estádio da Luz"], "valsassina": ["Colégio Valsassina"],
    "santa_justa": ["Elevador de Santa Justa"], "aqueduto": ["Aqueduto das Águas Livres"], "comercio": ["Praça do Comércio"], "rossio": ["Rossio", "Praça Dom Pedro IV"],
    "marques": ["Marquês de Pombal", "Praça Marquês de Pombal"], "se": ["Sé de Lisboa", "Igreja de Santa Maria Maior"], "panteao": ["Panteão Nacional"],
    "estrela": ["Basílica da Estrela"], "ccb": ["Centro Cultural de Belém"], "maat": ["MAAT"], "lxfactory": ["LX Factory"], "vasco_tower": ["Torre Vasco da Gama"],
    "oriente": ["Gare do Oriente", "Estação do Oriente"], "campo_pequeno": ["Campo Pequeno"], "amoreiras": ["Amoreiras"], "gloria": ["Elevador da Glória"],
    "bica": ["Elevador da Bica"], "lavra": ["Elevador do Lavra"], "telecabine": ["Telecabine Lisboa", "Telecabine Lisbon"], "senhora_monte": ["Miradouro da Senhora do Monte"],
    "santa_luzia": ["Miradouro de Santa Luzia"], "sao_pedro": ["Miradouro de São Pedro de Alcântara"], "graca": ["Miradouro da Graça", "Miradouro Sophia de Mello Breyner"],
    "lumiar": ["Paço do Lumiar"], "airport": ["Aeroporto Humberto Delgado", "Aeroporto de Lisboa", "Lisbon Portela Airport"], "cais_sodre": ["Cais do Sodré"],
    "martim_moniz": ["Praça do Martim Moniz", "Martim Moniz"], "prazeres": ["Cemitério dos Prazeres"], "almada_castle": ["Castelo de Almada"],
}
cands = [(nm(r) or "", pt(r), 3) for r in places] + [(b["name"], (b["x"], b["z"]), 5 + min(3, b["area"] / 2000)) for b in named] + [(nm(r) or "", pt(r), 4) for r in infra if nm(r)]
landmarks = {}
for key, opts in LANDMARKS.items():
    best = None
    for o in opts:
        for n, p, score in cands:
            if not n: continue
            s = score + (3 if n == o else 1 if n.startswith(o) else 0) if o.lower() in n.lower() else -1
            if s >= 0 and inside(p[0], p[1]) and (best is None or s > best[0]): best = (s, n, p)
        if best: break
    if best: landmarks[key] = {"name": best[1], "x": best[2][0], "z": best[2][1]}
print("landmarks", {k: v["name"] for k, v in landmarks.items()}, flush=True)

# tram 28: shortest path over tram rails from Martim Moniz to Prazeres
tnodes, tid, tadj = [], {}, collections.defaultdict(list)
def tn(x, z):
    k = (round(x * 2), round(z * 2))
    if k not in tid: tid[k] = len(tnodes); tnodes.append((x, z))
    return tid[k]
for line in trams:
    ids = [tn(x, z) for x, z in line]
    for a, b in zip(ids, ids[1:]):
        L = math.dist(tnodes[a], tnodes[b]); tadj[a].append((b, L)); tadj[b].append((a, L))
# join nearby loose ends (tracks split by junctions mapped as separate nodes)
ends = [i for i in range(len(tnodes)) if len(tadj[i]) == 1]
for i in ends:
    for j in ends:
        if i < j and math.dist(tnodes[i], tnodes[j]) < 6: tadj[i].append((j, 1)); tadj[j].append((i, 1))
def nearest_t(x, z): return min(range(len(tnodes)), key=lambda i: math.dist(tnodes[i], (x, z)))
def tpath(a, b):
    dist, prev, q = {a: 0}, {}, [(0, a)]
    while q:
        d, n = heapq.heappop(q)
        if n == b: break
        if d > dist[n]: continue
        for m, L in tadj[n]:
            if d + L < dist.get(m, 1e18): dist[m] = d + L; prev[m] = n; heapq.heappush(q, (d + L, m))
    if b not in dist: return None
    p = [b]
    while p[-1] != a: p.append(prev[p[-1]])
    return [list(map(lambda v: round(v, 1), tnodes[i])) for i in reversed(p)]
def ll(lat, lon): return ((lon - LON0) * M_LON, -(lat - LAT0) * M_LAT)
tram28 = None
if tnodes:
    via = [ll(38.71612, -9.13562), ll(38.71667, -9.13056), ll(38.70995, -9.13337), ll(38.71072, -9.14167), ll(38.71294, -9.15967), ll(38.71439, -9.16934)]
    route = []
    for a, b in zip(via, via[1:]):
        seg = tpath(nearest_t(*a), nearest_t(*b))
        if seg is None: route = None; break
        route += seg if not route else seg[1:]
    tram28 = route
if not tram28:
    # the tracks aren't connected in the data: follow the streets the 28 runs along instead
    radj = collections.defaultdict(list)
    for (a, b), e in edges.items():
        if e[2] in ("street", "avenue", "alley", "pedestrian"):
            L = math.dist(nodes[a], nodes[b]); radj[a].append((b, L)); radj[b].append((a, L))
    # prefer streets that have tram rails
    tram_cells = set()
    for line in trams:
        for x, z in line: tram_cells.add((int(x // 12), int(z // 12)))
    def rnear(x, z): return min(radj.keys(), key=lambda i: math.dist(nodes[i], (x, z)))
    def rpath(a, b):
        dist, prev, q = {a: 0}, {}, [(0, a)]
        while q:
            d, n = heapq.heappop(q)
            if n == b: break
            if d > dist[n]: continue
            for m, L in radj[n]:
                mx, mz = (nodes[n][0] + nodes[m][0]) / 2, (nodes[n][1] + nodes[m][1]) / 2
                w = L * (0.35 if (int(mx // 12), int(mz // 12)) in tram_cells else 1)
                if d + w < dist.get(m, 1e18): dist[m] = d + w; prev[m] = n; heapq.heappush(q, (d + w, m))
        p = [b]
        while p[-1] != a: p.append(prev[p[-1]])
        return [[round(nodes[i][0], 1), round(nodes[i][1], 1)] for i in reversed(p)]
    via = [ll(38.71612, -9.13562), ll(38.71667, -9.13056), ll(38.70995, -9.13337), ll(38.71072, -9.14167), ll(38.71294, -9.15967), ll(38.71439, -9.16934)]
    tram28 = []
    for a, b in zip(via, via[1:]):
        seg = rpath(rnear(*a), rnear(*b))
        tram28 += seg if not tram28 else seg[1:]
print("tram28 points", len(tram28) if tram28 else None, flush=True)
stop_names = [("Martim Moniz", 38.71612, -9.13562), ("Graça", 38.71667, -9.13056), ("Portas do Sol", 38.71213, -9.13038), ("Sé", 38.70995, -9.13337),
              ("Baixa", 38.70972, -9.13722), ("Chiado", 38.71072, -9.14167), ("Calhariz – Bica", 38.71000, -9.14650), ("Estrela", 38.71294, -9.15967), ("Prazeres", 38.71439, -9.16934)]
tram_stops = []
if tram28:
    cum = [0]
    for a, b in zip(tram28, tram28[1:]): cum.append(cum[-1] + math.dist(a, b))
    for n, la, lo in stop_names:
        p = ll(la, lo)
        k = min(range(len(tram28)), key=lambda i: math.dist(tram28[i], p))
        if math.dist(tram28[k], p) < 200: tram_stops.append({"name": n, "s": round(cum[k], 1)})
    tram_stops.sort(key=lambda s: s["s"])

piers = []
for r in infra:
    if r["subtype"] == "pier":
        g = P(wkb.loads(r["geometry"]))
        if g.geom_type == "LineString": piers.append({"pts": [[round(x, 1), round(z, 1)] for x, z in g.simplify(1).coords]})
        elif g.geom_type == "Polygon": piers.append({"poly": [[round(x, 1), round(z, 1)] for x, z in g.simplify(1).exterior.coords]})
lamps = [list(pt(r)) for r in infra if r["class"] == "street_lamp"]
benches = [list(pt(r)) for r in infra if r["class"] == "bench"]
ferries = [{"name": nm(r) or "", "x": pt(r)[0], "z": pt(r)[1]} for r in infra if r["class"] == "ferry_terminal"]
def polyc(g, tol=2):
    g = g.simplify(tol)
    if g.geom_type == "Polygon": return [[[round(x, 1), round(z, 1)] for x, z in g.exterior.coords]]
    if g.geom_type == "MultiPolygon": return [[[round(x, 1), round(z, 1)] for x, z in p.exterior.coords] for p in g.geoms]
    if g.geom_type == "LineString": return [[[round(x, 1), round(z, 1)] for x, z in g.coords]]
    return []
world = {
    "origin": {"lat": LAT0, "lon": LON0, "mLat": M_LAT, "mLon": M_LON, "x0": X0, "z0": Z0, "w": WW, "d": DD},
    "parishes": [{"name": n, "poly": polyc(g, 20)} for n, g in parishes],
    "labels": labels, "stations": stations, "landmarks": landmarks,
    "airport": {"runways": [polyc(g, 1) for g in runways], "aprons": [polyc(g, 2) for g in aprons], "taxiways": [polyc(g, 1) for g in taxiways], "helipads": [list(map(round, (g.centroid.x, g.centroid.y))) for g in helipads]},
    "tram28": tram28, "tramStops": tram_stops, "trams": trams, "funiculars": funiculars, "rails": rails,
    "piers": piers, "lamps": lamps, "benches": benches[:4000], "ferries": ferries, "named": named,
}
json.dump(world, open(os.path.join(OUT, "world.json"), "w"), separators=(",", ":"), ensure_ascii=False)
for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(os.path.join(OUT, f)))
