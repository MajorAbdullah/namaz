import preact from "@preact/preset-vite";
import { defineConfig } from "vitest/config";

// Tauri serves the built files, and in development expects the dev server on a fixed port.
export default defineConfig({
  plugins: [preact()],
  clearScreen: false,
  // Rust's build folder is not the pages' business; watching it breaks on locked files.
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "chrome105", outDir: "dist", emptyOutDir: true },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
