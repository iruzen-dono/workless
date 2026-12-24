# Workless Desktop

The desktop client for a Workless instance. It is **not** a second backend:
the API is the product's public contract and the app consumes it exactly like
the web client does. The Rust shell owns what needs the machine — the tray,
notifications, the single-instance guard, dialogs — and the UI is a webview
with its own design (the web stays the browser client).

## Stack

| | |
|---|---|
| Shell | Tauri 2 — Rust (`desktop/src-tauri`), tray icon + menu, single instance |
| UI | React 19 + TypeScript + Vite (`desktop/src`), hash routing |
| Data | `@tanstack/react-query` against `src/lib/api.ts` — the web client's API surface, ported |
| Design | « Workless Noir » — black & white (zinc): near-black ground, paper-white ink, light hairlines, the accent is white (no colour accent — only status inks), Newsreader titles, Inter UI, JetBrains Mono data, film grain, no gradient/blur, one theme — `desktop/DESIGN.md` |

The API client is a port, not a copy-paste of the UI: same endpoints and types
(`src/lib/types.ts` borrowed from the web), but `apiBase()` follows the server
URL the session stores, and a 401 clears the session and fires
`workless:unauthorized` (the shell shows the login screen) instead of a Next
redirect.

## Native pieces

- `tauri-plugin-single-instance` — a second launch focuses the window.
- Tray (`workless` id) — « Ouvrir Workless » / « Quitter », left click shows.
- `tauri-plugin-notification`, `-store`, `-dialog`, `-os`, `-process`, `-opener`, `-updater`.
- `keyring` (crate, Windows-native) — the token lives in the **Windows Credential
  Manager** (service `app.workless.desktop`), behind three commands:
  `keychain_set` / `keychain_get` / `keychain_delete`. The webview keeps a
  localStorage mirror so `getToken()` stays synchronous and rehydrates it from
  the vault before the first render; clearing localStorage no longer signs you out.
- Capabilities: `desktop/src-tauri/capabilities/default.json`.

## Dev

Prerequisites on Windows: Rust (rustup, x86_64-pc-windows-msvc) and the MSVC
C++ Build Tools (`Microsoft.VisualStudio.2022.BuildTools` + VCTools).

```bash
cd desktop
npm install
npm run dev              # vite alone (browser at :1420)
npm run tauri dev        # the real window
npx tsc --noEmit         # types
npm run build            # tsc + vite build (webview bundle)
npm run tauri build      # MSI/NSIS bundle (needs the icons)
```

## Layout

```
desktop/
  src/
    main.tsx, router.tsx        hash router + QueryClient
    lib/api.ts                  the API client (all endpoints)
    lib/session.ts              instance URL + user; token mirror (the token itself is in the keychain)
    lib/keychain.ts             wraps the three Rust keychain commands
    lib/metrics.ts, notify.ts, windows.ts   cockpit metrics, notifications, run windows
    lib/format.ts               dates, durations, status ink
    components/Shell.tsx        sidebar + content shell
    components/TitleBar.tsx     44 px custom titlebar: drag region, resize edges, breadcrumb, Ctrl K, Lancer, window controls
    components/CommandPalette.tsx, UpdatePanel.tsx, NoticeWatcher.tsx, RequireAuth.tsx, ui.tsx
    pages/…                     Cockpit, Runs, Workflows, Builder, Approvals, Schedules,
                                Queue, Analytics, Integrations, Keys, Assistant, Settings, Login
    styles/tokens.css, base.css Workless Noir tokens and atoms
  src-tauri/
    Cargo.toml, tauri.conf.json, capabilities/, src/lib.rs (tray + plugins)
```

## What works today

- login against any instance (URL + credentials), token in the Windows Credential
  Manager (localStorage mirror), 401 → login screen
- shell: sidebar, Ctrl K palette, Cockpit (up, heartbeat, queue, approvals,
  recent runs, launch)
- Runs list + RunDetail: SSE live stream, cancel/retry/replay, pin, audit
  pack, share, compare, « Fenêtre » (own window, `run-<id>`)
- Workflows + WorkflowDetail: steps, deploy, execute, versions, diff,
  restore, export/import, clone, templates, webhooks
- Builder: React Flow canvas (@xyflow/react)
- Approvals, Schedules, Queue, Analytics, Integrations, Keys, Assistant
  (stream), Settings
- Native: tray (Ouvrir / Quitter), single instance, notifications on a new
  failed run / pending approval (NoticeWatcher, 30 s), app icon, keychain,
  in-app updates (below)
- Tests: vitest — 15 tests in 4 files (api 401 + bearer, format, session, CommandPalette)

CI: the `desktop` job runs `npm ci`, `tsc --noEmit`, `npm test`, the vite
build and `cargo check` on `windows-latest`.

## Updates (tauri-plugin-updater)

Same loop as the Hermes desktop app: check → notify → download → restart.

- Endpoint: `https://github.com/iruzen-dono/workless/releases/latest/download/latest.json`
  (the manifest is an asset of the **latest** release, read from `tauri.conf.json >
  plugins.updater.endpoints`; `pubkey` is the minisign public key).
- At launch (once per session, `sessionStorage` flag) the shell calls `check()` and fires a
  native notification when a newer version exists. **Réglages → Mises à jour** (Settings page)
  shows the version, *Vérifier les mises à jour*, the notes, progress, *Installer* and
  *Redémarrer maintenant* (`relaunch()`).
- Signing: a minisign keypair lives OUTSIDE the repo —
  `~/.tauri/workless.key` (private) + `.pub`. Build with
  `TAURI_SIGNING_PRIVATE_KEY=~/.tauri/workless.key npm run tauri build` →
  `Workless_<v>_x64-setup.exe.sig` next to the NSIS bundle
  (`bundle.createUpdaterArtifacts: true`).
- Publishing: `node scripts/latest-json.mjs v0.23.0 [notes.md]` writes `latest.json`
  from the signed NSIS bundle, then attach `latest.json`, the setup and its `.sig`
  to the GitHub release. The installed app follows on its next launch.
- Losing the private key means no more updates: keep it backed up.
