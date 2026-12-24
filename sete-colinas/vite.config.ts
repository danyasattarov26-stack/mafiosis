import { defineConfig } from "vite";
import { gzipSync } from "node:zlib";
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";

// Hosts compress JSON and JS on the fly but serve binary files raw: ship the big .bin files gzipped
// (the game decompresses them with DecompressionStream) and drop the raw copies from the build.
const gzipBins = () => {
  let outDir = "dist";
  return {
  name: "gzip-bins",
  apply: "build" as const,
  configResolved(c: { build: { outDir: string } }) { outDir = c.build.outDir; },
  closeBundle() {
    for (const f of ["data/height.bin", "data/buildings.bin", "data/roads.bin", "data/ground.bin", "data/parish.bin", "data/m_height.bin", "data/m_ground.bin", "data/m_sea.bin", "data/m_city.bin", "data/isl_madeira.bin", "data/isl_azores.bin"]) {
      const p = join(outDir, f);
      if (!existsSync(p)) continue;
      writeFileSync(p + ".gz", gzipSync(readFileSync(p), { level: 9 }));
      unlinkSync(p);
    }
  },
  };
};

export default defineConfig({
  base: "./",
  plugins: [gzipBins()],
  build: { target: "es2022", chunkSizeWarningLimit: 4000, license: { fileName: "THIRD-PARTY-NOTICES.md" } } as any,
  server: { host: "127.0.0.1" },
});
