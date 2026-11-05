import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  // Nothing is inlined, because the Content-Security-Policy in public/_headers blocks data: fonts.
  build: { outDir: "../../dist/client", emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
