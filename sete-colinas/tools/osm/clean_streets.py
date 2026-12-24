# Post-pass over the baked map (public/data): make the streets match the real city better.
#  - building boxes that sit on a real street (OSM arcades, covered passages, footprints drawn over the
#    road) are dropped: in the game they were walls across the road
#  - service lanes that run under buildings or end in short stubs (driveways, parking aisles) are dropped:
#    they drew roads through courtyards and lawns
# Idempotent: run after bake.py.
import json, struct, math, collections, os
import numpy as np
import sys
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "public", "data")
raw = open(os.path.join(D, "buildings.bin"), "rb").read()
n = struct.unpack("<I", raw[4:8])[0]
B = np.frombuffer(raw, dtype="<f4", count=n * 6, offset=8).reshape(n, 6)
names = np.frombuffer(raw, dtype="<u2", count=n, offset=8 + n * 24)
cls = np.frombuffer(raw, dtype="u1", count=n, offset=8 + n * 26)
R = json.load(open(os.path.join(D, "roads.json")))
kinds, N, E = R["kinds"], R["nodes"], R["edges"]
ne = len(E) // 6
C = 20
G = collections.defaultdict(list)
for i, (x, z, w, d, rot, h) in enumerate(B):
    r = math.hypot(w, d) / 2
    for gx in range(int((x - r) // C), int((x + r) // C) + 1):
        for gz in range(int((z - r) // C), int((z + r) // C) + 1): G[(gx, gz)].append(i)
def hit(px, pz, shrink=0.6):
    for i in G.get((int(px // C), int(pz // C)), ()):
        x, z, w, d, rot, h = B[i]
        c, s = math.cos(rot), math.sin(rot); dx, dz = px - x, pz - z
        if abs(dx * c - dz * s) < w / 2 - shrink and abs(dx * s + dz * c) < d / 2 - shrink: return i
    return -1
def samples(k, step=2.0):
    a, b = E[k * 6], E[k * 6 + 1]
    ax, az, bx, bz = N[a * 2], N[a * 2 + 1], N[b * 2], N[b * 2 + 1]
    L = math.hypot(bx - ax, bz - az); m = max(1, int(L / step))
    return [(ax + (bx - ax) * t / m, az + (bz - az) * t / m) for t in range(m + 1)], L
DRIVE = {"street", "avenue", "motorway", "pedestrian", "dirt"}
on_road = collections.Counter()
drop_edge = set()
for k in range(ne):
    kind = kinds[E[k * 6 + 2]]
    if E[k * 6 + 4] & 1: continue  # bridges pass over
    pts, L = samples(k)
    hits = [hit(x, z) for x, z in pts]
    if kind in DRIVE:
        for i in hits:
            if i >= 0: on_road[i] += 2
        # the carriageway's edges too: a house box that eats into the lanes is a wall in the game
        if kind != "pedestrian":
            a_, b_ = E[k * 6], E[k * 6 + 1]
            tx, tz = N[b_ * 2] - N[a_ * 2], N[b_ * 2 + 1] - N[a_ * 2 + 1]; l = math.hypot(tx, tz) or 1
            off = max(0.0, E[k * 6 + 3] / 20 - 1.0)
            for x, z in pts:
                for sd in (-1, 1):
                    i = hit(x - tz / l * off * sd, z + tx / l * off * sd, 0.3)
                    if i >= 0: on_road[i] += 1
    elif kind == "alley" and any(i >= 0 for i in hits):
        drop_edge.add(k)
# a building is a wall across the street when a real street runs ≥ 4 m inside it
drop_b = {i for i, c in on_road.items() if c >= 3}
# short dead-end service stubs (repeat: removing one can expose the next)
deg = collections.Counter()
def rebuild_deg():
    deg.clear()
    for k in range(ne):
        if k in drop_edge: continue
        deg[E[k * 6]] += 1; deg[E[k * 6 + 1]] += 1
for _ in range(6):
    rebuild_deg(); changed = False
    for k in range(ne):
        if k in drop_edge or kinds[E[k * 6 + 2]] != "alley": continue
        a, b = E[k * 6], E[k * 6 + 1]
        L = math.hypot(N[b * 2] - N[a * 2], N[b * 2 + 1] - N[a * 2 + 1])
        if (deg[a] == 1 or deg[b] == 1) and L < 25: drop_edge.add(k); changed = True
    if not changed: break
keep = [i for i in range(n) if i not in drop_b]
with open(os.path.join(D, "buildings.bin"), "wb") as f:
    f.write(struct.pack("<4sI", b"LXB1", len(keep)))
    f.write(B[keep].astype("<f4").tobytes()); f.write(names[keep].astype("<u2").tobytes()); f.write(cls[keep].astype("u1").tobytes())
R["edges"] = [v for k in range(ne) if k not in drop_edge for v in E[k * 6:k * 6 + 6]]
json.dump(R, open(os.path.join(D, "roads.json"), "w"), separators=(",", ":"))
print(f"buildings {n} -> {len(keep)} (dropped {len(drop_b)} over streets); road edges {ne} -> {ne - len(drop_edge)} (dropped {len(drop_edge)} service lanes)")
