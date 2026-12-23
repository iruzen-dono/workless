# Workless Desktop — design v3.1 « zinc »

ADN monochrome sombre Vercel / Linear / Notion, calibré pour l'usage continu et
la vitesse d'exécution : shell et canvas quasi noirs, surfaces par paliers de
gris, texte par trois pas, accent = le blanc, statuts pastel. Une serif
éditoriale pour les titres de page (Newsreader), Inter pour l'UI, JetBrains
Mono pour les sorties, les traces et les données.

**Toujours** : pas de dégradé décoratif, pas de flou/glow, pas de chrome
marketing, pas d'ombres lourdes, pas de couleurs criardes, un seul mode.

## Tokens (`src/styles/tokens.css`)

| Groupe | Noms |
|---|---|
| Shell / canvas / surfaces | `--ground` #09090b (shell, sidebar), `--canvas` #0c0c0e (main), `--surface` #111113 (cartes, nœuds), `--raised` #17171b (champs, hover) |
| Texte | `--paper` #fafafa, `--muted` #a1a1aa, `--faint` #71717a |
| Filets | `--rule` (blanc 8 %), `--rule-strong` #27272a (zinc-800) |
| Clavier | `--zinc-600` #52525b (focus ring), `--zinc-900` rgba(24,24,27,.8) (sélection), `--ring` = 0 0 0 1px zinc-600 |
| Accent | `--signal` #fafafa, `--signal-hi` #ffffff, `--signal-ink` #09090b, `--signal-soft` (blanc 6 %) |
| Statuts | `--ok` #82c292, `--brick` #e88273, `--ochre` #ddb066, `--idle` #71717a (+ `-soft` 12 %) |
| Élévation | `--shadow-1`, `--shadow-2`, `--shadow-pop` (noires, discrètes) |
| Radius | `--r-xs` 6 (inputs, boutons sm), `--r-sm` 8, `--r-md` 10, `--r-lg` 14, `--r-pill` |
| Type | `--serif` (Newsreader), `--sans` (Inter), `--mono` (JetBrains Mono) |
| Rythme | `--sidebar-w` 240 (repliée : 56), `--titlebar-h` 44 |
| Mouvement | `--ease`, `--fast` 90ms (hover/active immédiats), `--med` 200ms |

**Accent = le blanc.** Le bouton `.btn.primary` est blanc sur noir (papier,
encre `--ground`). Aucun accent coloré : les seules couleurs sont les statuts,
en pastel. La sélection (nav active, etc.) = `--zinc-900` + indicateur fin
(filet vertical 1px ou point 6px `--paper`), jamais un bloc saturé.

## Atomes (`src/styles/base.css`)

`.eyebrow` · `.display` · `.card` · `.card-raised` · `.btn` (+ `.primary` `.danger`
`.ghost` `.sm`) · `.input` · `.pill` (+ `.ok` `.brick` `.ochre` `.signal` `.idle`) ·
`.table` · `kbd` · `.spinner` · `.skeleton` · `.linkish` · `.anim-in` · `.anim-pop`

Ne redéfinis **jamais** font-family, radius ou ombre en inline : utilise ces
classes et les tokens. Le style inline reste bon pour la mise en page (comme
`src/pages/Cockpit.tsx`, la référence).

## Ergonomie desktop

- **Titlebar** (`TitleBar`, 44 px, `decorations: false`) : marque + breadcrumb
  `Workspace / Page`, accès rapide `Ctrl K`, bouton `Lancer` contrasté, trois
  boutons de fenêtre, 8 bords de redimensionnement. Rendu sur Shell **et** Login.
- **Sidebar** (240 px, rétractable à 56 px via `ChevronsLeft/Right`) : bloc
  workspace en haut (nom + chevron, mène à Instance), navigation plate en trois
  sections, `icônes lucide 16 px strokeWidth 1.5`, badge d'approbations,
  `daemon · Ns` (battement du scheduler, vert si < 90 s) et bloc utilisateur en bas.
- **Clavier** : `Ctrl/Cmd K` ouvre la palette (évènement `workless:palette`),
  `:focus-visible` = ring 1px `--zinc-600`, hover/active < 100 ms.
- **Densité** : paddings serrés, lignes de tableau ~11 px de padding vertical,
  logs en mono compacts, l'inspecteur du Builder est un panneau latéral repliable.
- **Icônes** : `lucide-react`, 14–16 px, `strokeWidth={1.5}`.

## Composition

- **Page** : `PageHeader` (`src/components/ui.tsx`) — eyebrow mono + `h1` serif
  31 px — puis les sections. Sous-titre via `children` du PageHeader.
- **Titre de section** : `h2` sans 15 px, `fontWeight: 650`, `letterSpacing:
  -0.01em` (voir `SectionTitle` dans Cockpit.tsx).
- **Carte** : `<div className="card">` (fond #111113, radius 10, filet 8 %) — pas
  de `boxShadow` inline.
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
  locales sont le Login (panneau « nuit » #060607).
- Les textes secondaires : `--muted` (lisible) ; `--faint` pour le tertiaire.
- La barre de titre est déjà rendue par `TitleBar` (Shell et Login) : ne la
  remets pas dans une page.
- Pas de glassmorphism, pas de backdrop-filter, pas de dégradé coloré, pas de
  `rounded-3xl`, pas de section hero.
