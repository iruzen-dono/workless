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

« Workless Noir » — black & white: paper-white ink on a near-black ground,
light hairlines, one accent (encre lumineuse), a film grain, a serif for the
titles. No gradient, no blur, no theme switch.
