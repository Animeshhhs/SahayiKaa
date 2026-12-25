import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // While developing, send /api calls to the backend on port 8000.
    proxy: { "/api": "http://localhost:8000" },
  },
});
