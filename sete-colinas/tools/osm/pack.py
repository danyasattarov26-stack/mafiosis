# Pack the baked map for the web: buildings.bin (LXB1 floats) → LXB2 (sorted by chunk, delta-coded decimetres, planar),
# roads.json nodes/edges → roads.bin (LXR1, delta-coded, planar). Big cuts in gzip size.
# usage: python3 -I pack.py <bakedir> <outdir>
import json, os, struct, sys, shutil
import numpy as np
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
zz = lambda a: ((a << 1) ^ (a >> 63)).astype("<u4")
def delta(a): return zz(np.diff(a.astype(np.int64), prepend=0))
raw = open(os.path.join(src, "buildings.bin"), "rb").read()
n = struct.unpack("<I", raw[4:8])[0]
B = np.frombuffer(raw, "<f4", n * 6, 8).reshape(n, 6)
names = np.frombuffer(raw, "<u2", n, 8 + n * 24)
cls = np.frombuffer(raw, "u1", n, 8 + n * 26)
ci = np.floor((B[:, 0] + 29120) / 320).astype(np.int64) + np.floor((B[:, 1] + 42240) / 320).astype(np.int64) * 1000
o = np.lexsort((B[:, 0], ci))
B, names, cls = B[o], names[o], cls[o]
cols = [delta(np.round(B[:, 0] * 10)), delta(np.round(B[:, 1] * 10)),
        np.clip(np.round(B[:, 2] * 10), 0, 65535).astype("<u2"), np.clip(np.round(B[:, 3] * 10), 0, 65535).astype("<u2"),
        np.round(np.mod(B[:, 4], 2 * np.pi) * 10000).astype("<u2"), np.clip(np.round(B[:, 5] * 10), 0, 65535).astype("<u2"),
        names.astype("<u2"), cls.astype("u1")]
with open(os.path.join(dst, "buildings.bin"), "wb") as f:
    f.write(struct.pack("<4sI", b"LXB2", n))
    for c in cols: f.write(c.tobytes())

def simplify_roads(N, E, R, tram, tol=1.0, maxlen=150.0):
    """Merge chains of plain degree-2 nodes (same kind/width/flags/name on both sides) with Douglas-Peucker:
    far fewer nodes and edges for the runtime road graph, same look. Junctions, signals, bridge decks and
    Tram 28 nodes stay."""
    nn, ne = len(N), len(E)
    deg = np.zeros(nn, np.int64); np.add.at(deg, E[:, 0], 1); np.add.at(deg, E[:, 1], 1)
    adj = [[] for _ in range(nn)]
    for k, (a, b) in enumerate(E[:, :2]): adj[a].append(k); adj[b].append(k)
    prot = deg != 2
    for i in R["lights"]: prot[i] = True
    for i in R["deck"]: prot[int(i)] = True
    tr = {(round(x), round(z)) for x, z in tram}
    for i in range(nn):
        if (round(N[i, 0]), round(N[i, 1])) in tr: prot[i] = True
        if not prot[i]:
            e1, e2 = E[adj[i][0]], E[adj[i][1]]
            if tuple(e1[2:]) != tuple(e2[2:]): prot[i] = True
            elif e1[4] & 2 and not ((e1[1] == i and e2[0] == i) or (e2[1] == i and e1[0] == i)): prot[i] = True
    used = np.zeros(ne, bool); out = []
    def dp(pts, ids):
        keep = [0, len(pts) - 1]; st = [(0, len(pts) - 1)]
        while st:
            i0, i1 = st.pop()
            if i1 - i0 < 2: continue
            A, B = pts[i0], pts[i1]; d = B - A; L = np.hypot(*d)
            seg = pts[i0 + 1:i1] - A
            dist = np.abs(seg[:, 0] * d[1] - seg[:, 1] * d[0]) / L if L > 1e-6 else np.hypot(seg[:, 0], seg[:, 1])
            j = int(np.argmax(dist))
            if dist[j] > tol or L > maxlen: m = i0 + 1 + j; keep.append(m); st += [(i0, m), (m, i1)]
        return [ids[k] for k in sorted(keep)]
    for s0 in range(nn):
        if not prot[s0]: continue
        for k in adj[s0]:
            if used[k]: continue
            chain = [s0]; cur = s0; ek = k; attrs = E[k, 2:]
            first_forward = E[k, 0] == s0
            while True:
                used[ek] = True
                nxt = E[ek, 1] if E[ek, 0] == cur else E[ek, 0]
                chain.append(nxt); cur = nxt
                if prot[cur]: break
                ek = adj[cur][0] if adj[cur][0] != ek else adj[cur][1]
                if used[ek]: break
            kept = dp(N[chain], chain) if len(chain) > 2 else chain
            for a, b in zip(kept, kept[1:]):
                out.append((a, b, *attrs) if first_forward or not (attrs[2] & 2) else (b, a, *attrs))
    for k in np.nonzero(~used)[0]: out.append(tuple(E[k]))  # loops with no junction
    E2 = np.array(out, np.int64)
    ref = np.zeros(nn, bool); ref[E2[:, 0]] = True; ref[E2[:, 1]] = True
    remap = -np.ones(nn, np.int64); remap[ref] = np.arange(ref.sum())
    E2[:, 0] = remap[E2[:, 0]]; E2[:, 1] = remap[E2[:, 1]]
    R["lights"] = [int(remap[i]) for i in R["lights"] if remap[i] >= 0]
    R["deck"] = {str(int(remap[int(i)])): v for i, v in R["deck"].items() if remap[int(i)] >= 0}
    print(f"roads: {nn} nodes / {ne} edges -> {int(ref.sum())} / {len(E2)}")
    return N[ref], E2

R = json.load(open(os.path.join(src, "roads.json")))
N = np.array(R.pop("nodes"), np.float64).reshape(-1, 2)
E = np.array(R.pop("edges"), np.int64).reshape(-1, 6)
N, E = simplify_roads(N, E, R, json.load(open(os.path.join(src, "world.json"))).get("tram28") or [])
with open(os.path.join(dst, "roads.bin"), "wb") as f:
    f.write(struct.pack("<4sII", b"LXR1", len(N), len(E)))
    for c in [delta(np.round(N[:, 0] * 10)), delta(np.round(N[:, 1] * 10)), delta(E[:, 0]), zz(E[:, 1] - E[:, 0]),
              E[:, 2].astype("u1"), E[:, 4].astype("u1"), E[:, 3].astype("<u2"), (E[:, 5] + 1).astype("<u2")]:
        f.write(c.tobytes())
json.dump(R, open(os.path.join(dst, "roads.json"), "w"), separators=(",", ":"), ensure_ascii=False)
hb = open(os.path.join(src, "height.bin"), "rb").read()
hdr = bytearray(hb[:24]); hdr[:4] = b"LXH3"  # rows delta-coded along x
h = np.frombuffer(hb[24:], "<i2").reshape(struct.unpack("<II", hb[4:12])[1], -1)
open(os.path.join(dst, "height.bin"), "wb").write(bytes(hdr) + np.diff(h, axis=1, prepend=0).astype("<i2").tobytes())
from PIL import Image
for nm in ("ground", "parish"):  # raw bytes: canvas PNG decoding is colour-managed on some browsers (Safari) and changes the codes
    a = np.asarray(Image.open(os.path.join(src, nm + ".png")))
    if a.ndim == 3: a = a[..., 0]
    open(os.path.join(dst, nm + ".bin"), "wb").write(struct.pack("<4sII", b"LXG1", a.shape[1], a.shape[0]) + a.astype("u1").tobytes())
for f in ( "parish.png", "world.json"): shutil.copy(os.path.join(src, f), os.path.join(dst, f))
for f in ("buildings.bin", "roads.bin", "roads.json", "height.bin"): print(f, os.path.getsize(os.path.join(dst, f)))
