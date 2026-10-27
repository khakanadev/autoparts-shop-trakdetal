import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// В режиме разработки запросы /api проксируются на сервер, поэтому CORS не нужен
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:3000" } },
});
