import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Dos versiones con el mismo servidor: "/" (Mar Abierto) y "/papel/".
  build: { chunkSizeWarningLimit: 1500, rollupOptions: { input: { mar: "index.html", papel: "papel/index.html" } } },
});
