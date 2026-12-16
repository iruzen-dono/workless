"use strict";

/**
 * Workless code sandbox — the HTTP face of `runner.cjs`.
 *
 * One door: `POST /run` with `{ code, input, timeout }`, one JSON answer.
 * `GET /health` for the container healthcheck. Everything else is 404.
 *
 * The caps here (256 KB body, 30 s timeout) are what a bad request could use
 * to take the service down; the container's own limits — no network route,
 * read-only root, memory / cpu / pids — are what a hostile script could use.
 */

const http = require("node:http");
const { execute } = require("./runner.cjs");

const PORT = Number.parseInt(process.env.SANDBOX_PORT || "3000", 10);
const MAX_BODY_BYTES = 256 * 1024;
const MAX_TIMEOUT_MS = 30000;

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    return send(res, 200, { ok: true });
  }

  if (req.method !== "POST" || req.url !== "/run") {
    return send(res, 404, { success: false, error: "Not found." });
  }

  let raw;
  try {
    raw = await readBody(req);
  } catch (e) {
    return send(res, 413, { success: false, error: `Payload rejected: ${e.message}` });
  }

  let payload;
  try {
    payload = JSON.parse(raw || "{}");
  } catch {
    return send(res, 400, { success: false, error: "Payload is not valid JSON." });
  }

  const code = payload.code;
  if (typeof code !== "string" || code.trim() === "") {
    return send(res, 400, { success: false, error: "No code provided" });
  }

  const timeout = Math.min(Math.max(1, Number(payload.timeout) || 5000), MAX_TIMEOUT_MS);
  const input = payload.input && typeof payload.input === "object" ? payload.input : {};

  const started = process.hrtime.bigint();
  let result;
  try {
    result = execute(code, input, timeout);
  } catch (e) {
    result = { success: false, error: (e && e.message) || "Execution failed" };
  }
  const durationMs = Number(process.hrtime.bigint() - started) / 1e6;

  return send(res, 200, { ...result, duration_ms: Math.round(durationMs) });
});

server.requestTimeout = 60000;
server.headersTimeout = 10000;

server.listen(PORT, "0.0.0.0", () => {
  process.stdout.write(`workless sandbox listening on :${PORT}\n`);
});
