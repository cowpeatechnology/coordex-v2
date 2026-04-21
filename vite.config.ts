import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4174,
    proxy: {
      "/api": "http://localhost:4319",
      "/events": "http://localhost:4319"
    }
  },
  build: {
    outDir: "dist/client"
  }
});
