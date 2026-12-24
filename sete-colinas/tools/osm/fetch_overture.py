# Pull the Lisbon box from Overture Maps (open data built on OpenStreetMap) into raw parquet files.
# usage: python3 -I fetch_overture.py <outdir> [theme/type ...]
import os, sys, time
import pyarrow.fs as pafs, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq

RELEASE = "2026-11-18.0"
# 14 x 14 km centred on 38.735 N, 9.16 W (Belém → Parque das Nações, Almada → Lumiar)
W, S, E, N = -9.4951, 38.5015, -8.8654, 39.1156
if os.environ.get("BBOX"): W, S, E, N = map(float, os.environ["BBOX"].split(","))  # islands.py

os.environ.setdefault("AWS_CA_BUNDLE", "/root/.ccr/ca-bundle.crt")
fs = pafs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("https_proxy") or None)

THEMES = {
    "buildings/building": ["id", "geometry", "bbox", "height", "num_floors", "class", "subtype", "names", "roof_shape", "facade_color", "roof_color", "min_height"],
    "buildings/building_part": ["id", "geometry", "bbox", "height", "num_floors", "min_height", "building_id"],
    "transportation/segment": ["id", "geometry", "bbox", "subtype", "class", "subclass", "names", "road_flags", "level_rules", "rail_flags", "connectors", "speed_limits", "access_restrictions", "road_surface", "width_rules"],
    "base/water": ["id", "geometry", "bbox", "subtype", "class", "names", "is_salt", "is_intermittent"],
    "base/land_use": ["id", "geometry", "bbox", "subtype", "class", "names"],
    "base/land": ["id", "geometry", "bbox", "subtype", "class", "names"],
    "base/infrastructure": ["id", "geometry", "bbox", "subtype", "class", "names", "height"],
    "divisions/division_area": ["id", "geometry", "bbox", "subtype", "class", "names", "division_id", "region", "country"],
    "places/place": ["id", "geometry", "bbox", "names", "basic_category", "taxonomy", "confidence"],
}

def fetch(key, out):
    theme, typ = key.split("/")
    path = f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={typ}/"
    d = ds.dataset(path, filesystem=fs, format="parquet")
    cols = [c for c in THEMES[key] if c in d.schema.names]
    f = (pc.field("bbox", "xmax") > W) & (pc.field("bbox", "xmin") < E) & (pc.field("bbox", "ymax") > S) & (pc.field("bbox", "ymin") < N)
    t = time.time()
    tb = d.to_table(columns=cols, filter=f)
    pq.write_table(tb, os.path.join(out, key.replace("/", "__") + ".parquet"))
    print(f"{key}: {tb.num_rows} rows, {time.time() - t:.0f} s", flush=True)

if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    keys = sys.argv[2:] or list(THEMES)
    for k in keys:
        try: fetch(k, out)
        except Exception as e: print(f"{k}: FAILED {e}", flush=True)
