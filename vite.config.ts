import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Dos versiones con el mismo servidor: "/" (papel) y "/mar/" (realista).
  build: { chunkSizeWarningLimit: 1500, rollupOptions: { input: { papel: "index.html", mar: "mar/index.html" } } },
});
