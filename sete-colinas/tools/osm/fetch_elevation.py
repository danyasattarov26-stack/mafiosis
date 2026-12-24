# Real terrain for the Lisbon box from the AWS Terrarium elevation tiles: resampled to a 10 m grid in local
# metres (x east, z south, origin at the box centre), written as Int16 decimetres.
# usage: python3 -I fetch_elevation.py <rawdir> <out.bin>
import math, os, sys, struct, urllib.request, io
import numpy as np
from PIL import Image

Z = 14
LAT0, LON0 = 38.735, -9.16
X0, Z0, WW, DD = -29120, -42240, 54720, 68160
RES = 20
NX, NZ = WW // RES + 1, DD // RES + 1
M_LAT = 111_132.954 - 559.822 * math.cos(2 * math.radians(LAT0))
M_LON = 111_412.84 * math.cos(math.radians(LAT0))

def tile_xy(lat, lon):
    n = 2 ** Z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y

raw, out = sys.argv[1], sys.argv[2]
os.makedirs(os.path.join(raw, "terrarium"), exist_ok=True)
lat_n, lat_s = LAT0 - Z0 / M_LAT, LAT0 - (Z0 + DD) / M_LAT
lon_w, lon_e = LON0 + X0 / M_LON, LON0 + (X0 + WW) / M_LON
x0, y0 = tile_xy(lat_n, lon_w); x1, y1 = tile_xy(lat_s, lon_e)
tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
W, H = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
mosaic = np.zeros((H, W), np.float32)
for ty in range(ty0, ty1 + 1):
    for tx in range(tx0, tx1 + 1):
        p = os.path.join(raw, "terrarium", f"{Z}_{tx}_{ty}.png")
        if not os.path.exists(p):
            for attempt in range(6):  # the proxy sometimes cuts a transfer short: retry into a temp file
                try:
                    urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png", p + ".part")
                    os.replace(p + ".part", p); break
                except Exception:
                    if attempt == 5: raise
        a = np.asarray(Image.open(p).convert("RGB")).astype(np.float32)
        h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = h
print("tiles", (tx1 - tx0 + 1) * (ty1 - ty0 + 1), "range", mosaic.min(), mosaic.max())
# sample on the local grid (bilinear)
lon = LON0 + (np.arange(NX) * RES + X0) / M_LON
lat = LAT0 - (np.arange(NZ) * RES + Z0) / M_LAT  # z south → latitude decreases
px = np.array([tile_xy(LAT0, l)[0] for l in lon]) - tx0
py = np.array([tile_xy(l, LON0)[1] for l in lat]) - ty0
px, py = px * 256 - 0.5, py * 256 - 0.5
gx, gy = np.meshgrid(px, py)
ix, iy = np.clip(np.floor(gx).astype(int), 0, W - 2), np.clip(np.floor(gy).astype(int), 0, H - 2)
fx, fy = gx - ix, gy - iy
h = (mosaic[iy, ix] * (1 - fx) * (1 - fy) + mosaic[iy, ix + 1] * fx * (1 - fy) + mosaic[iy + 1, ix] * (1 - fx) * fy + mosaic[iy + 1, ix + 1] * fx * fy)
dm = np.clip(np.round(h * 10), -32000, 32000).astype("<i2")
with open(out, "wb") as f:
    f.write(struct.pack("<4sIIIii", b"LXH2", NX, NZ, RES, X0, Z0))
    f.write(dm.tobytes())
print("grid", NX, "x", NZ, "min", h.min(), "max", h.max(), "bytes", os.path.getsize(out))
