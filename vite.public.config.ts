import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL("./apps/public-web", import.meta.url)),
  envDir: projectRoot,
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./packages/shared/src", import.meta.url)),
      "@core": fileURLToPath(new URL("./packages/tournament-core/src", import.meta.url)),
      "@public": fileURLToPath(new URL("./apps/public-web/src", import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL("./dist/public", import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    fs: { allow: [projectRoot] },
  },
});
