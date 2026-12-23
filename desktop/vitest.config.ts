import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Vitest gets its own file: vite.config.ts is the Tauri dev server config
// (port 1420, strict) and has no business knowing about the test runner.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
