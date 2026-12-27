import path from "node:path";
import { defineConfig } from "@playwright/test";

const root = import.meta.dirname;
const backend = path.resolve(root, "../backend");
const dbPath = path.resolve(backend, "database/e2e-desktop.sqlite");

// Not a secret: it only encrypts the throwaway SQLite database this suite builds.
const TEST_APP_KEY = "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

/**
 * The desktop app is a React build inside a Tauri shell; its UI runs in a plain
 * browser unchanged (the Tauri commands are no-ops outside the shell), so the
 * suite serves the same `vite build` output `vite preview` exposes and talks to
 * a real backend, exactly like the web suite next door — on its own ports and
 * its own database file.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    // The desktop window's default size: a layout that breaks at 1280×840 is
    // the defect this suite exists to catch.
    viewport: { width: 1280, height: 840 },
  },
  webServer: [
    {
      command: "php artisan serve --port=8002",
      cwd: backend,
      url: "http://127.0.0.1:8002/up",
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        APP_KEY: TEST_APP_KEY,
        APP_ENV: "testing",
        APP_DEBUG: "true",
        DB_CONNECTION: "sqlite",
        DB_DATABASE: dbPath,
        QUEUE_CONNECTION: "sync",
        CACHE_STORE: "array",
        SESSION_DRIVER: "array",
        WORKLESS_HTTP_ALLOW_PRIVATE: "true",
        // The desktop SPA runs on :4173 and calls the API on :8002 — the CORS
        // policy (backend/config/cors.php) only lets listed origins read a response.
        CORS_ALLOWED_ORIGINS: "http://localhost:4173,http://127.0.0.1:4173",
      },
    },
    {
      // Build inside the server command, like the web suite: a preview of a
      // stale dist would test the last edit, not this one.
      command: "npm run build && npm run preview -- --port 4173 --strictPort",
      cwd: root,
      url: "http://localhost:4173",
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
