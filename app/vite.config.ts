import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// The app is a static site: it runs entirely in the browser and talks to Dropbox directly.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  plugins: [preact()],
  build: { outDir: "../dist-app", emptyOutDir: true },
});
