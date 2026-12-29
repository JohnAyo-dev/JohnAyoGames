import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

export default defineConfig({
  root: here,
  plugins: [react()],
  resolve: { alias: { "@wordsmith": resolve(root, "src"), "@config": resolve(root, "config") } },
  server: { port: 5174 },
  build: { outDir: resolve(root, "dist-dev"), emptyOutDir: true }
});
