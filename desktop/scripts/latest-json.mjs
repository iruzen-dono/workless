#!/usr/bin/env node
// Écrit latest.json — le manifeste que tauri-plugin-updater lit sur la dernière release.
// Usage (depuis desktop/) : node scripts/latest-json.mjs <tag> [notes.md]
//   ex. : node scripts/latest-json.mjs v0.23.0 notes.md
// Prérequis : un `npm run tauri build` signé a produit
//   src-tauri/target/release/bundle/nsis/Workless_<version>_x64-setup.exe(.sig)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const conf = JSON.parse(readFileSync(resolve(root, "src-tauri/tauri.conf.json"), "utf8"));
const version = conf.version;

const tag = process.argv[2];
if (!tag) {
  console.error("usage: node scripts/latest-json.mjs <tag> [notes.md]");
  process.exit(1);
}

const exe = `Workless_${version}_x64-setup.exe`;
const bundle = resolve(root, "src-tauri/target/release/bundle/nsis", exe);
const sig = `${bundle}.sig`;
if (!existsSync(bundle) || !existsSync(sig)) {
  console.error(`missing ${bundle} or its .sig — did the build run with TAURI_SIGNING_PRIVATE_KEY?`);
  process.exit(1);
}

const notesFile = process.argv[3];
const notes = notesFile && existsSync(notesFile) ? readFileSync(notesFile, "utf8") : "";
const url = `https://github.com/iruzen-dono/workless/releases/download/${tag}/${exe}`;

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(sig, "utf8").trim(),
      url,
    },
  },
};

writeFileSync(resolve(root, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`latest.json → version ${version} · ${url}`);
