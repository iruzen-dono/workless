# Workless Desktop

The desktop client for a Workless instance — a Rust shell (Tauri 2) around a
webview that speaks the same API as the web client.

The full documentation (stack, native pieces, layout) is
[`../docs/desktop.md`](../docs/desktop.md).

## Quick start

```bash
npm install
npm run tauri dev     # needs Rust + MSVC Build Tools on Windows
```

Other scripts: `npm run build` (tsc + vite), `npm test` (vitest),
`npm run tauri build` (MSI/NSIS bundle).

## Design

« Papier & encre » — ink on paper, one accent (encre bleue), hairline rules,
mono for data. No gradient, no blur, no theme switch. The web client is the
night side; this is the daylight one.
