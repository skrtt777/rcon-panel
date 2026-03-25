import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import fs from "fs";

const HLL_ASSETS = path.resolve("../../hll_rcon_tool/assets/images");
const HLL_ASSETS_PREFIX = "/hll-assets/";

function serveHllAssets() {
  return {
    name: "serve-hll-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(HLL_ASSETS_PREFIX)) return next();
        const rel = decodeURIComponent(req.url.slice(HLL_ASSETS_PREFIX.length));
        const filePath = path.join(HLL_ASSETS, rel);
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();
        const ext = path.extname(filePath).toLowerCase();
        const types = { ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
        res.setHeader("Content-Type", types[ext] || "application/octet-stream");
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveHllAssets()],
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
