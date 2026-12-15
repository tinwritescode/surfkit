import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  root: resolve(__dirname, "src/ui"),
  base: "./",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(__dirname, "dist/ui"),
    emptyOutDir: true,
    sourcemap: true,
    target: "chrome120",
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/ui/popup.html"),
        sidepanel: resolve(__dirname, "src/ui/sidepanel.html"),
      },
    },
  },
});
