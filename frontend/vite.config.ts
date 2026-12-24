/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // user-event tests can take a few seconds on a busy runner, more so with coverage on.
    testTimeout: 15_000,
    coverage: {
      provider: "v8",
      reportOnFailure: true,
      include: ["src/**/*.{ts,tsx}"],
      // main.tsx only mounts <App /> into the page; App and everything under it is tested.
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/vite-env.d.ts", "src/main.tsx"],
      // Console table, a copy of it for the CI job summary, and an HTML report.
      reporter: ["text", ["text", { file: "coverage.txt", maxCols: 200 }], "html"],
      // `npm run coverage` (and so CI) fails if any of these drops below 90%.
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
    },
  },
});
