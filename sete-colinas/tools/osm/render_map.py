# Render the baked game world (public/data) to a big map image: terrain, land use, buildings, roads,
# metro, tram 28, landmarks and labels. usage: python3 -I render_map.py <datadir> <outdir> [m_per_px]
import json, math, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

data, out = sys.argv[1], sys.argv[2]
MPP = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
X0, Z0, WW, DD = -29120, -42240, 54720, 68160
PX, PZ = int(WW / MPP), int(DD / MPP)
os.makedirs(out, exist_ok=True)
P = lambda x, z: ((x - X0) / MPP, (z - Z0) / MPP)

# ---- terrain: height hill-shade ----
with open(os.path.join(data, "height.bin"), "rb") as f:
    _, NX_, NZ_, RES, _, _ = struct.unpack("<4sIIIii", f.read(24))
    h = np.frombuffer(f.read(), "<i2").reshape(NZ_, NX_).astype(np.float32) / 10
gy, gx = np.gradient(h, RES)
shade = np.clip(0.75 - (gx * -0.7 + gy * -0.7) * 0.9, 0.35, 1.15)
shade_img = Image.fromarray((np.clip(shade / 1.15, 0, 1) * 255).astype(np.uint8)).resize((PX, PZ), Image.BILINEAR)
height_img = Image.fromarray(np.clip(h * 0.5, 0, 255).astype(np.uint8)).resize((PX, PZ), Image.BILINEAR)

# ---- land use from ground.png ----
g = np.asarray(Image.open(os.path.join(data, "ground.png")))
if g.ndim == 3: g = g[..., 0]
PAL = np.array([
    [236, 230, 218],  # 0 urban land
    [86, 150, 196],   # 1 water
    [170, 208, 140],  # 2 park
    [118, 168, 98],   # 3 forest
    [240, 224, 176],  # 4 sand
    [150, 200, 120],  # 5 pitch
    [244, 240, 230],  # 6 plaza
    [196, 196, 200],  # 7 airport paved
    [220, 226, 170],  # 8 farm
    [184, 204, 176],  # 9 cemetery
    [214, 206, 214],  # 10 industrial
    [196, 220, 160],  # 11 airfield grass
], np.uint8)
col = PAL[np.clip(g, 0, 11)]
base = Image.fromarray(col).resize((PX, PZ), Image.NEAREST).filter(ImageFilter.SMOOTH)
a = np.asarray(base).astype(np.float32)
water = np.asarray(Image.fromarray((g == 1).astype(np.uint8) * 255).resize((PX, PZ), Image.BILINEAR)) > 127
s = np.asarray(shade_img).astype(np.float32) / 255 * 1.15
ht = np.asarray(height_img).astype(np.float32) / 0.5
land = a * s[..., None] * (1 - np.clip(ht / 900, 0, 0.12))[..., None]
a = np.where(water[..., None], a * (0.95 - 0 * s[..., None]), land)
img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
d = ImageDraw.Draw(img, "RGBA")

# ---- buildings ----
with open(os.path.join(data, "buildings.bin"), "rb") as f:
    magic, n = struct.unpack("<4sI", f.read(8))
    b = np.frombuffer(f.read(n * 24), "<f4").reshape(n, 6)
for x, z, w, dd, rot, bh in b:
    c, sn = math.cos(rot), math.sin(rot)
    pts = []
    for u, v in ((-w / 2, -dd / 2), (w / 2, -dd / 2), (w / 2, dd / 2), (-w / 2, dd / 2)):
        pts.append(P(x + u * c + v * sn, z - u * sn + v * c))
    t = min(1, bh / 60)
    d.polygon(pts, fill=(int(214 - 70 * t), int(170 - 60 * t), int(140 - 40 * t), 255))
print("buildings", n)

# ---- roads ----
r = json.load(open(os.path.join(data, "roads.json")))
nodes = r["nodes"]; kinds = r["kinds"]; E = r["edges"]
NX = lambda i: P(nodes[2 * i], nodes[2 * i + 1])
STY = {"motorway": ((214, 120, 50), (246, 190, 80)), "avenue": ((170, 150, 120), (255, 236, 170)),
       "street": ((168, 160, 150), (255, 255, 255)), "alley": ((190, 182, 172), (250, 248, 244)),
       "dirt": ((160, 130, 90), (214, 192, 150)), "pedestrian": ((200, 190, 180), (246, 238, 226))}
order = ["dirt", "alley", "pedestrian", "street", "avenue", "motorway"]
edges = [E[k:k + 6] for k in range(0, len(E), 6)]
for layer in (0, 1):
    for kd in order:
        ki = kinds.index(kd)
        for a_, b_, k, wdm, fl, nm in edges:
            if k != ki: continue
            wpx = max(1, wdm / 10 / MPP)
            if fl & 1: cc = ((120, 40, 30), (214, 70, 50))[layer]
            else: cc = STY[kd][layer]
            d.line([NX(a_), NX(b_)], fill=cc, width=int(round(wpx + (2 if layer == 0 else 0))))
print("roads", len(edges))

W = json.load(open(os.path.join(data, "world.json")))
# rails & tram 28
for rl in W.get("rails", []):
    pts = rl["pts"] if isinstance(rl, dict) else rl
    if len(pts) >= 2: d.line([P(*p[:2]) for p in pts], fill=(90, 90, 100, 255), width=2)
t28 = W["tram28"]
d.line([P(*p[:2]) for p in t28], fill=(240, 180, 0, 255), width=max(3, int(5 / MPP * 2)))
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONTB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
sc = max(0.8, 2 / MPP)
f_l = ImageFont.truetype(FONTB, int(34 * sc)); f_m = ImageFont.truetype(FONTB, int(22 * sc)); f_s = ImageFont.truetype(FONT, int(16 * sc))
def label(x, z, text, font, fill=(30, 30, 40), stroke=(255, 255, 255)):
    px, pz = P(x, z)
    d.text((px, pz), text, font=font, fill=fill, anchor="mm", stroke_width=max(2, int(3 * sc)), stroke_fill=stroke)
# metro stations
for st in W["stations"]:
    px, pz = P(st["x"], st["z"]); rr = 7 * sc
    d.ellipse([px - rr, pz - rr, px + rr, pz + rr], fill=(200, 30, 40), outline=(255, 255, 255), width=max(1, int(2 * sc)))
    d.text((px + rr + 3, pz), "M " + st["name"], font=f_s, fill=(150, 20, 30), anchor="lm", stroke_width=int(2 * sc), stroke_fill=(255, 255, 255))
# area labels
for lb in sorted(W["labels"], key=lambda l: -l["rank"]):
    label(lb["x"], lb["z"], lb["name"].upper() if lb["rank"] == 0 else lb["name"], f_l if lb["rank"] == 0 else f_m, (60, 60, 80))
# landmarks
for k, lm in W["landmarks"].items():
    px, pz = P(lm["x"], lm["z"]); rr = 10 * sc
    big = k in ("valsassina", "lumiar", "comercio", "castelo")
    d.ellipse([px - rr, pz - rr, px + rr, pz + rr], fill=(255, 210, 0) if big else (40, 110, 200), outline=(20, 20, 20), width=max(2, int(2 * sc)))
    d.text((px, pz - rr - 4), lm["name"], font=f_m if big else f_s, fill=(10, 10, 10), anchor="md", stroke_width=int(3 * sc), stroke_fill=(255, 255, 255))
# frame, scale bar, title
d.rectangle([0, 0, PX - 1, PZ - 1], outline=(20, 20, 20), width=6)
x0, y0 = 60 * sc, PZ - 80 * sc
d.rectangle([x0, y0, x0 + 1000 / MPP, y0 + 14 * sc], fill=(20, 20, 20))
d.rectangle([x0 + 500 / MPP, y0, x0 + 1000 / MPP, y0 + 14 * sc], fill=(255, 255, 255), outline=(20, 20, 20))
d.text((x0, y0 - 6 * sc), "0", font=f_s, fill=(0, 0, 0), anchor="mb"); d.text((x0 + 1000 / MPP, y0 - 6 * sc), "1 km", font=f_s, fill=(0, 0, 0), anchor="mb")
d.text((60 * sc, 50 * sc), "GTA: LISBON  -  1:1 world map of Greater Lisbon, 47.4 x 37.8 km", font=f_l, fill=(20, 20, 20), stroke_width=int(3 * sc), stroke_fill=(255, 255, 255))
d.text((60 * sc, 100 * sc), "Map data: OpenStreetMap contributors (ODbL) via Overture Maps; elevation: Mapzen Terrarium", font=f_s, fill=(40, 40, 40), stroke_width=int(2 * sc), stroke_fill=(255, 255, 255))

img.resize((PX // 2, PZ // 2), Image.LANCZOS).save(os.path.join(out, "map_full.jpg"), quality=88)
hx, hz = PX // 2, PZ // 2
for name, box in {"map_1_northwest.jpg": (0, 0, hx, hz), "map_2_northeast.jpg": (hx, 0, PX, hz), "map_3_southwest.jpg": (0, hz, hx, PZ), "map_4_southeast.jpg": (hx, hz, PX, PZ)}.items():
    img.crop(box).save(os.path.join(out, name), quality=88)
print("done", PX, PZ)
