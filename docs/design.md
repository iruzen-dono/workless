# Design — « Noir »

A monochrome dark interface: zinc ground, a step-lighter surfaces, 1px
white-alpha hairlines, near-white ink for titles and actions, two greys for
descriptions and metadata, and one monochrome accent — the primary action is
white on black. Calm on purpose, in the manner of Vercel, Linear and Notion.

This is not a theme. There is one look, no toggle, and the rules below are what
keep it coherent as pages are added.

## Rules

1. **One theme, no switch.** No `dark:` variants, no preference, no second
   palette. If a colour is needed, it is defined once in `globals.css`.
2. **Nothing floats.** No diffuse shadows (`shadow-lg`, `shadow-xl`), no neon or
   rainbow gradients, no `border-2`. A panel is separated by a 1px rule or one
   step of background, never by elevation. `backdrop-blur-md` is allowed only
   behind an overlay (modal, drawer, palette), never on a resting surface.
3. **One accent, and it is monochrome.** `--color-signal` is `#fafafa` — the
   primary CTA is white on black (`bg-signal text-signal-ink`). Links, focus and
   the active item reuse the same near-white. Saturated colour appears on status
   marks only.
4. **Statuses are a 6px dot or a thin word — never a filled badge.** `.stamp`
   renders the dot and the word; `STATUS_STYLES` is text-only. Colour alone is
   never the label: the word is always there.
5. **Tables are ledgers.** `.ledger`: uppercase headers in `text-xs`, tracking
   0.06em, `--color-faint`, one hairline under the header, hairline separators
   (`border-zinc-800/60` ≈ `--color-rule`), never zebra striping. Always wrapped
   in `overflow-x-auto` so a dense table scrolls inside its block.
6. **Every page opens with a masthead.** An index number that matches the rail,
   a title, one line of description, and the provenance of what is shown on the
   right (counts, page, time read).
7. **Numbers are set, not printed raw.** `.numeral` uses tabular figures so a
   column of durations aligns.
8. **No invented data.** An empty instance shows `—` or `0`, never a plausible
   placeholder. The dashboard reads the API; it does not guess.
9. **4px grid.** Spacing comes from `4, 8, 12, 16, 24, 32, 48, 64`; marketing and
   auth pages are airy, application pages (dashboard, editor, logs) are compact
   and aligned to the same grid.

## Type

| Role | Face | Use |
|---|---|---|
| UI | `--font-sans` — Geist (`next/font/google`, variable `--font-geist-sans`) | Body, labels, buttons, titles |
| Display | `--font-display` — same Geist stack | Page titles, figures |
| Data | `--font-mono` — Geist Mono (`--font-geist-mono`) | ids, durations, logs, CLI, keys, timestamps |

No serif. Hierarchy comes from weight (400/500/600) and space: titles are set at
weight 600, tracking -0.02em; body 14px; descriptions 13px.

`.eyebrow` is the small section label: sans, 11px, weight 500, uppercase, 0.08em
tracking, `--color-faint`.

## Palette

Measured against `--color-ground` (#09090b) with the WCAG formula.

| Token | Value | Contrast | Use |
|---|---|---|---|
| `--color-ground` | `#09090b` | — | Page background (zinc-950) |
| `--color-surface` | `#111113` | — | Panels, cards, tables (≈ `bg-zinc-900/50`) |
| `--color-raised` | `#18181b` | — | Hover, quiet fills (zinc-900) |
| `--color-paper` | `#fafafa` | 19.06 | Titles, actions, body (zinc-50) |
| `--color-muted` | `#a1a1aa` | 7.76 | Descriptions (zinc-400) |
| `--color-faint` | `#82828b` | 5.22 | Labels, metadata, table heads (one step above zinc-500) |
| `--color-rule` | `rgba(255,255,255,.08)` | — | 1px hairlines, resting border |
| `--color-rule-strong` | `rgba(255,255,255,.18)` | — | Focus/active border, input border |
| `--color-signal` | `#fafafa` | — | CTA fill, active item, focus ring |
| `--color-signal-ink` | `#09090b` | 19.06 on signal | Ink **on** a signal fill |
| `--color-signal-text` | `#fafafa` | 19.06 | Links and hover text |
| `--color-ok` | `#4ade80` | 11.42 | completed |
| `--color-ochre` | `#fbbf24` | 11.92 | running, paused, partial |
| `--color-brick` | `#f87171` | 7.19 | failed, destructive text |
| `--color-brick-deep` | `#dc2626` | — | Destructive button fill |
| `--color-idle` | `#82828b` | 5.22 | pending, cancelled |

The brief lists `#71717a` (zinc-500) for labels; measured on the ground it is
4.12:1 — under AA for text, and the browser axe pass fails on the builder page.
`--color-faint` therefore sits one step higher, `#82828b` (5.22:1 on the ground,
4.95:1 on a surface, 4.65:1 on a raised row). A sentence stays `--color-muted`
or `--color-paper`.

## Components

| Class / component | What it does |
|---|---|
| `.masthead` + `Masthead`/`MetaItem` | Page header: eyebrow, title, description, provenance block |
| `.ledger` | Ruled table: 12px uppercase heads, hairlines, no striping |
| `.stamp` + `ExecutionStatus` | Status: 6px round dot + the word, coloured by `STATUS_INK` |
| `.eyebrow` | Small uppercase label (sans) |
| `.numeral` | Tabular figures in the display face |
| `.panel` | 1px rule + surface, radius 8px, no shadow |
| `Button` | `rounded-md`, sans 13px weight 500. `default` = white on black; `outline`, `secondary`, `ghost`, `destructive`, `link`. Heights 28/32/36px |
| `Input` | `bg-ground` (#09090b), 1px `--color-rule`, `rounded-md`, focus = `ring-1 ring-zinc-600` + `border-rule-strong` |
| `Badge` | `rounded-md`, text 11px, hairline border — never a solid colour block |
| Overlays (modal, drawer, ⌘K) | `bg-[#111113]/90 backdrop-blur-md border border-rule`, 150ms ease-out |
| Icons | `lucide-react`, 16px in UI, 14px in lists, `strokeWidth={1.5}` |
| `RunRibbon` | The run as a strip of blocks, one per step, in order — the shape of a run before its labels |
| Audit document | `GET /api/executions/{id}/audit.html` — same palette, one self-contained file, inverted to paper by `@media print` |

## Surfaces

| Surface | Shape |
|---|---|
| **Landing** (`/`) | Airy: one masthead, a figure you can check (the run strip and its measured durations), the argument — no card wall |
| **Auth / onboarding** (`/login`, `/register`) | One centred panel on the ground; a single primary button; errors inline beside the field |
| **Dashboard** (`/dashboard`) | Compact masthead, a statement row of figures, the recent-runs ledger |
| **Workflow catalogue** (`/dashboard/workflows`) | `.ledger` rows + search; template browser as a ruled grid |
| **Editor / graph** (`/dashboard/workflows/[id]`) | Canvas on `#09090b`, zinc hairlines; nodes `rounded-md` `bg-raised` with a 1px border (status ink); handles as 7px dots; panels `rounded-lg` |
| **Runs & logs** (`/dashboard/executions`, `[id]`, compare) | RunRibbon, steps ledger, raw JSON in `JsonBlock` (mono, hairline, scroll inside its block) |
| **API keys / billing** (`/dashboard/keys`, `/dashboard/integrations`) | Ledger of keys (prefix, scopes, last used), one primary action per screen, secrets never printed |
| **Settings** (`/dashboard/schedules`, `/dashboard/queue`, `/dashboard/analytics`, assistant) | Ledgers and panels only; charts in the two status inks (`--color-ok`, `--color-brick`) on a hairline grid |

## The strip

Statuses as colour without structure would be a guess; the strip is the answer.
It exists because a table of steps tells you *what* ran, and the question people
actually ask at 2am is *where it stopped being the run it was supposed to be*.

- One block per step, equal width, 28px tall, 3px apart. Colour is the status
  (`STATUS_INK`), and the failing block gets an outline so it reads even in
  greyscale.
- The header states it in words: `12 étape(s) · rupture à l'étape 9`.
- A loop collapses to its first pass and the header says `N passages`.
- Every block links to `#step-<id>`, so the strip doubles as a table of contents.

## Adding a page

1. Take the next number from the rail in `dashboard/layout.tsx` and use the same
   number in the masthead.
2. Start with `<Masthead index title description meta>`; put counts in
   `MetaItem`, not in the body.
3. Lists become `.ledger` tables inside `overflow-x-auto`; a single object gets
   a `.panel` with a ruled header.
4. Any new colour must be added to `globals.css` with its measured contrast.
5. No `shadow-lg`/`shadow-xl`, no `border-2`, no gradient — a review of the
   diff should catch all three with a `grep`.

## What is deliberately absent

- A light theme, a density switcher, an accent-colour picker.
- Cards inside cards, gradient washes, glass panels, floating action buttons.
- Saturated colour outside status marks.
- Icon-only status colours without a word (colour alone is not a label).
- Illustrations or empty-state drawings. An empty state is one title and one
  line of instruction.

## Motion

The vocabulary stays small on purpose: an entrance fades and travels 6 px, an
overlay takes 150 ms, a list marches 45 ms apart, and the only loop is the
running stamp's dot.

| Token | Value | Where it runs |
| --- | --- | --- |
| ease | `cubic-bezier(0.2, 0.7, 0.2, 1)` | every entrance (`EASE_OUT` in `components/motion/motion.tsx`) |
| fast | 120 ms | hover / press |
| base | 180 ms | overlays, page arrival (`.page-enter`, `app/dashboard/template.tsx`) |
| enter | 320–420 ms | `Reveal` (420 ms), `StaggerItem` (320 ms) |
| stagger | 45 ms | children of `Stagger` (the landing run strip) |
| travel | 6 px | `y: 6 → 0` on `Reveal` / `StaggerItem` |
| rise | 22 px / 700 ms | `Rise` — le titre du hero arrive par ligne |
| draw | 0.4 s (0.85 s sur le segment d'échec) | `DrawIn` — la bande-trace se dessine au scroll (`scaleX`) |
| spark | 900 ms | `Sparkline` du Cockpit — `pathLength=1` puis `stroke-dashoffset` |
| loop | 1.8 s | `.stamp[data-status="running"]::before` — the only infinite animation |

Axe cannot compute `color-contrast` on the landing: the hero is overlapped by
decorative layers (canvases, DotPattern), so the rule answers `incomplete` for
every node. The tokens stay measured on the ground (table above), and the glyph
field is capped at alpha 0.10 outside hover (`hoverInk` 0.30) — the worst case is
still `--color-ground`. Contrast is enforced where axe can read the pixels
(login, dashboard, builder), not here.

Rules:

- only `opacity` and `transform` are animated — never `width`, `height`, `top` or `left`;
- `MotionProvider` (in `providers.tsx`) sets `reducedMotion="user"`, and
  `globals.css` stops CSS animation and transition under
  `prefers-reduced-motion: reduce`: a reader who asked for less motion gets the
  final frame, and a number lands at once;
- figures count with tabular numerals (`CountUp`, adapted from Craftwork's
  Number Ticker / Magic UI, licence header kept in the file);
- one entrance per region on load; nothing moves once it has arrived — no
  parallax, no scroll hijack, no ambient looping in the app;
- status colour never animates: the running dot breathes, every other state is still.

## Effets de la landing (MCP de design)

La landing emprunte aux composants du portfolio (React Bits, Craftwork Blank,
Motion) — chacun adapté aux tokens Noir, licence conservée dans l'en-tête.

| Effet | Fichier | Où |
| --- | --- | --- |
| `DotPattern` | `components/ui/dot-pattern.tsx` (Blank, Craftwork) | derrière le hero, grille statique, masque radial |
| `ScrollProgress` | `components/ui/scroll-progress.tsx` (Blank) | cheveu blanc 1 px en haut de page |
| `LogTabs` | `components/log-tabs.tsx` | section 02 — onglets Reprendre / Rejouer (`layoutId`) |
| `CopyInstall` | `components/copy-install.tsx` | section 03 — bouton Copier |
| `ShinyText` | `components/effects/shiny-text.tsx` | eyebrow du hero |
| `GlyphBackground` | `components/effects/glyph-background.tsx` (animate-ui) | fond vivant — enroule la landing (traînée pointeur, ondes au clic) ; `haze` 0.10, `hoverInk` 0.30 |
| `Aurora` | `components/effects/aurora.tsx` (React Bits) | nappe grise dans le hero |
| `Magnet` | `components/effects/magnet.tsx` | les deux CTA du hero |
| `StarBorder` | `components/effects/star-border.tsx` + `star-cta.tsx` | CTA final « Démarrer » |
| `ClickSpark` | `components/effects/click-spark.tsx` | racine de la landing |

Règles tenues : le `glow` de DotPattern (points en boucle) n'est pas repris ; le fond de la
landing (champ de glyphes `glyph-background.tsx` + `aurora.tsx`, animate-ui / React Bits,
et la bande `.landing-scan` de globals.css) boucle en permanence — hors application ;
`prefers-reduced-motion` coupe tout ; tout
nouveau composant client passe par un wrapper client quand il transporte une
fonction (`as={Link}` ne se sérialise pas depuis un Server Component).
