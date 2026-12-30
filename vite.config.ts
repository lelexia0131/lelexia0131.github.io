import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [{ src: "node_modules/pdfjs-dist/{cmaps,standard_fonts,LICENSE}", dest: "pdfjs", rename: { stripBase: 2 } }],
    }),
  ],
  base: "/",
  server: {
    fs: { allow: ["src", "index.html", "public", "node_modules"] },
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
});
