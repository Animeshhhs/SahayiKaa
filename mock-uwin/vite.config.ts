import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The backend serves the built site at this address.
  base: "/mock-uwin/",
  server: { port: 5174 },
});
