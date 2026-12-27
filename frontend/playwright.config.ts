import path from "node:path";
import { defineConfig } from "@playwright/test";

const backend = path.resolve(__dirname, "../backend");
const dbPath = path.resolve(backend, "database/e2e.sqlite");

// Not a secret: it only encrypts the throwaway SQLite database this suite builds.
const TEST_APP_KEY = "base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "php artisan serve --port=8001",
      cwd: backend,
      url: "http://127.0.0.1:8001/up",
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
        // The compare suite calls a server this harness starts on localhost, which
        // `http_request` refuses by default. This is the documented opt-in for a
        // self-hosted instance; the guard's own unit tests run without it.
        WORKLESS_HTTP_ALLOW_PRIVATE: "true",
        // A runner that lives outside the built-in list: the suites prove it
        // executes and that the builder renders it without knowing it.
        WORKLESS_STEPS: JSON.stringify({
          echo_test: "Tests\\Fixtures\\EchoRunner",
        }),
        // The Assistant needs an agent; the same fixture stands in for it, and
        // echoes the prompt so the page test can see the workspace context.
        WORKLESS_AGENT_ENABLED: "true",
        WORKLESS_ASSISTANT_ENABLED: "true",
        WORKLESS_AGENT_BINARY: "php tests/Fixtures/fake-agent.php",
        // The e2e SPA runs on :3100 and calls the API on :8001 — the CORS policy
        // (backend/config/cors.php) only lets listed origins read a response.
        CORS_ALLOWED_ORIGINS: "http://localhost:3100,http://127.0.0.1:3100",
      },
    },
    {
      // Serve the standalone build, not `next dev`: a dev server left in this
      // directory keeps the lock, and this also exercises the Docker artifact.
      command: "npm run build && node e2e/serve-standalone.mjs",
      url: "http://localhost:3100/login",
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        PORT: "3100",
        NEXT_PUBLIC_API_URL: "http://127.0.0.1:8001/api",
      },
    },
  ],
});
