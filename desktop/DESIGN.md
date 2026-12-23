# Workless Desktop — design v3 « Workless Noir »

Noir & blanc. La nuit montre l'encre : fond presque noir, blanc papier,
hairlines clairs, un seul accent (encre lumineuse), un grain de film rampant.
Une serif éditoriale pour les titres, Inter pour l'UI, JetBrains Mono pour les
données. Toujours : **pas de dégradé décoratif, pas de flou, un seul mode**.

## Tokens (`src/styles/tokens.css`)

| Groupe | Noms |
|---|---|
| Noirs | `--ground` #09090b (page), `--surface` #101013 (cartes), `--raised` #17171b (champs, hover) |
| Blanc | `--paper` #f5f2e9 (texte), `--muted`, `--faint` |
| Filets | `--rule` (10 % blanc), `--rule-strong` (22 %) |
| Accent | `--signal` #93b4ef, `--signal-hi`, `--signal-ink`, `--signal-soft` |
| Statuts | `--ok`, `--brick`, `--ochre`, `--idle` (+ `-soft` pour ok/brick/ochre) |
| Élévation | `--shadow-1`, `--shadow-2`, `--shadow-pop`, `--ring` |
| Radius | `--r-xs` 6, `--r-sm` 9, `--r-md` 12, `--r-lg` 16, `--r-pill` |
| Type | `--serif` (Newsreader), `--sans` (Inter), `--mono` (JetBrains Mono) |
| Rythme | `--sidebar-w` 218, `--titlebar-h` 38 |
| Mouvement | `--ease`, `--fast` 120ms, `--med` 220ms |

Le bouton `.btn.primary` est **blanc sur noir** (papier, encre `--ground`).
L'accent bleu sert aux liens, au focus, à la navigation active.

## Atomes (`src/styles/base.css`)

`.eyebrow` · `.display` · `.card` · `.card-raised` · `.btn` (+ `.primary` `.danger`
`.ghost` `.sm`) · `.input` · `.pill` (+ `.ok` `.brick` `.ochre` `.signal` `.idle`) ·
`.table` · `kbd` · `.spinner` · `.skeleton` · `.linkish` · `.anim-in` · `.anim-pop`

Ne redéfinis **jamais** font-family, radius ou ombre en inline : utilise ces
classes et les tokens. Le style inline reste bon pour la mise en page (comme
`src/pages/Cockpit.tsx`, la référence).

## Composition

- **Page** : `PageHeader` (`src/components/ui.tsx`) — eyebrow mono + `h1` serif
  31 px — puis les sections. Sous-titre via `children` du PageHeader.
- **Titre de section** : `h2` sans 15 px, `fontWeight: 650`, `letterSpacing:
  -0.01em` (voir `SectionTitle` dans Cockpit.tsx).
- **Carte** : `<div className="card">` (radius 12 + ombre noire) — pas de
  `boxShadow` inline.
- **Statistique** : label `.eyebrow`, valeur `fontFamily: var(--mono)` 25-26 px,
  hint `var(--faint)` 11.5 px (voir `Tile` dans Cockpit.tsx).
- **Tableau** : `<table className="table">`, `th` = mono 9.5 px majuscules
  espacées (automatique), `td` 12.5 px, hover `--raised`.
- **Filet de statut** dans une liste : barre de 2 px à gauche de la ligne,
  couleur `var(--${statusInk(status)})` (voir `ruleInk` dans Runs.tsx).
- **Actions par ligne** : une seule action visible, le reste dans un menu `…`
  (pas 5 boutons bordés alignés dans la cellule).
- **Vide** : `Empty` — centre, `--faint`, 12.5 px.
- **Erreur** : `ErrorCard`.
- **Chargement** : `.skeleton` (blocs) plutôt qu'un simple « Chargement… ».

## Mouvement

- Les pages arrivent avec `.anim-in` (le Shell le fait déjà par route).
- Dialogues / palettes : `.anim-pop` + `--shadow-pop`.
- Hover : `transition: … var(--fast) var(--ease)`.
- Respecte `prefers-reduced-motion` (déjà géré dans base.css).

## À faire / à ne pas faire

- 1 seule action primaire par écran (`.btn.primary` = blanc sur noir).
- Pas plus d'une rangée de filtres ; un champ rechercher, un select, c'est tout.
- N'écris pas de couleur en dur : `var(--…)`. Les seuls écrans à valeurs
  locales sont le Logins (panneau « nuit » #060607).
- Les textes secondaires : `--muted` (lisible) ; `--faint` est déjà adapté au noir.
- La barre de titre est déjà rendue par `TitleBar` (Shell et Login) : ne la
  remets pas dans une page.
- Pas de glassmorphism, pas de backdrop-filter, pas de dégradé coloré.
