import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs on :8000 (see README).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: Object.fromEntries(
      ["/api", "/photos", "/fake-pay"].map((path) => [path, "http://localhost:8000"]),
    ),
  },
});
