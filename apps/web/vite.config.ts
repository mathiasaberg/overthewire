import { cpSync, createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const MAPS_DIR = resolve(__dirname, "../../packages/data/maps");

/** Serverar genererade kartor från packages/data/maps under /maps (dev) och kopierar dem vid build. */
function mapsPlugin(): Plugin {
  const types: Record<string, string> = { ".png": "image/png", ".json": "application/json" };
  return {
    name: "otw-maps",
    configureServer(server) {
      server.middlewares.use("/maps", (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? "/").split("?")[0]!)).replace(/^([/\\])+/, "");
        const file = join(MAPS_DIR, rel);
        if (!file.startsWith(MAPS_DIR) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      cpSync(MAPS_DIR, resolve(__dirname, "dist/maps"), {
        recursive: true,
        filter: (src) => !src.endsWith("preview.png"),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), mapsPlugin()],
  server: { port: 5173 },
});
