# Changelog

Newest first. Work in progress goes under `## [Unreleased]`; when a release is
tagged, that section is renamed to `## [x.y.z] - YYYY-MM-DD` and a fresh
`[Unreleased]` is opened above it. Release notes are written from this file.

## [Unreleased]

_Nothing yet._

## [1.5.0] - 2027-01-01

### Added
- **Une invitation expirée reste visible — et révocable.** `GET /api/invitations` ne filtre plus
  sur `expires_at` : les invitations non acceptées, expirées comprises, restent dans la liste
  avec `expired: true`. La page Équipe (web) et la page Équipe desktop affichent « expirée » au
  lieu de la date, et le bouton Révoquer reste là — avant, une invitation morte disparaissait
  sans laisser de trace.
- **La note de déploiement — `docs/deploy.md`.** Source + `APP_KEY`, les réglages du domaine à
  poser avant le premier build (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `FRONTEND_URL`,
  `CORS_ALLOWED_ORIGINS`), TLS derrière un proxy, backups, upgrades et rollback, la santé
  (`/up`, `/api/metrics`, heartbeat) et ce que le projet n'est pas : pas de SaaS, nœud unique.
- **e2e du parcours d'invitation.** `e2e/invitations.spec.ts` clique le chemin entier dans un
  navigateur : admin → lien → `/invite/{token}` → « créer un compte » (register `?next=`) →
  retour au lien → « Rejoindre » → `/dashboard`, et `/api/auth/me` dit Acme.
- **a11y de la page publique.** `/invite/{token}` rejoint la suite axe (labels associés, règles,
  contraste).
- **vitest du `?next=`** : login et register reviennent au chemin local, un `?next=//evil…`
  retombe sur `/dashboard`.

### Fixed
- **`FRONTEND_URL` manquait au compose** : le backend construit les liens d'invitation avec
  `config('workless.frontend_url')`, et docker-compose ne la passait pas — un déploiement sur
  domaine émettait des liens vers `http://localhost:3000`. Elle est maintenant dans
  `x-app-env` (`${FRONTEND_URL:-http://localhost:3000}`) et documentée dans `.env.example`.

## [1.4.0] - 2026-12-30

### Added
- **Le builder : la carte de santé du dernier run.** Quand rien n'est en cours, le canvas
  porte le résultat de la fois d'avant : chaque nœud prend le statut de son step, et un
  bandeau « dernier run #id · statut · durée · heure » (lien vers l'exécution) le dit.
  Pendant un run live, le live reprend la main ; le panneau de config affiche statut et
  durée du nœud sélectionné. (`applyLastRun` / `clearLastRun` dans le store.)
- **View transitions.** Le contenu du dashboard se repose d'une page à l'autre
  (`<ViewTransition>` React 19.3, key=pathname, crossfade 180 ms) ; désactivé sous
  `prefers-reduced-motion`. Le rail et la barre ne bougent pas.
- **Le Tableau : la file d'attention en tête.** Une section « à traiter » (approbations en
  attente, runs en échec < 24 h) seulement s'il y a quelque chose — liens directs.
- **États vides harmonisés.** `EmptyState` gagne une prop `bare` ; executions, workflows
  (avec l'action « Créer un workflow ») et analytics passent par le gabarit.
- **Desktop : page Équipe.** Membres (rôle modifiable, retirer), ajouter un compte existant,
  invitation par lien (copier le lien), invitations en attente — route `team` + entrée nav.
- **Desktop : Cockpit.** Bandeau « à traiter » (approbations, échecs 24 h, jobs en échec
  dans la queue) au-dessus des tuiles.
- Tests : `workflowStore` (2), page Tableau (2, + stub IntersectionObserver), desktop
  Équipe (2) — vitest web **91** (26 fichiers), desktop **18** (5 fichiers).

## [1.3.0] - 2026-12-30

### Added
- **Renommer un espace.** `PATCH /api/workspaces/{workspace}` (admin dans cet espace, 404
  hors membership) et le champ « Nom de l'espace » sur la page Équipe.
- **Invitations par lien.** `POST /api/invitations` (admin) crée un lien pour une adresse
  sans compte — le token n'est stocké qu'en SHA-256, vit 7 jours, ne s'affiche qu'une fois ;
  `GET /api/invitations/{token}` est public (la page `/invite/{token}` dit qui invite, où,
  pour quel rôle) ; `POST /api/invitations/{token}/accept` exige la session de la même
  adresse → membre créé + espace courant ; `GET /api/invitations` liste les invitations en
  attente, `DELETE /api/invitations/{invitation}` les révoque. Page Équipe : carte
  « invitation par lien » + liste « invitations en attente ».
- `/login` et `/register` acceptent `?next=` (chemin local seulement) pour revenir au lien
  après connexion ou inscription.
- e2e `members.spec.ts` : inviter, changer un rôle, retirer, basculer d'espace → 38 tests,
  16 specs.
- 5 routes → **93 routes** ; migration `invitations` ; `InvitationTest` (12), vitest 87.

## [1.2.9] - 2026-12-30

### Added
- **Membres & espaces.** `GET/POST/PATCH/DELETE /api/members` : un admin invite un compte
  existant par e-mail, change son rôle (`admin` / `member`) ou le retire ; l'espace garde
  toujours au moins un admin (422 sur le dernier). `GET /api/workspaces` liste les espaces
  d'un utilisateur et `POST /api/workspaces/{workspace}/switch` écrit
  `users.current_workspace_id` — `SetCurrentWorkspace` le lit d'abord, puis retombe sur le
  premier membership comme avant. Page `/dashboard/members` (Équipe) et sélecteur d'espace
  dans la barre quand on en a plus d'un. 6 routes → 87.
- Migration `users.current_workspace_id` ; `MemberTest` (12) + page Équipe (3 vitest).

## [1.2.8] - 2026-12-30

### Security
- Dépendances : `composer update` des 4 paquets touchés par les advisories publiées le 28/12 —
  `egulias/email-validator` 4.0.5 → 4.0.7 (2 high), `league/commonmark` 2.11.4 → 2.13.0
  (medium), `nette/utils` v4.1.6 → 4.1.7 (low), `predis/predis` v3.8.2 → v3.9.0 (medium).
  `composer audit` repasse au vert, ce qui débloque le job `audits (composer + npm)` et les
  3 PR Dependabot (#233, #234, #235).

## [1.2.7] - 2026-12-27

### Added
- **Mot de passe oublié.** `/forgot-password` (lien depuis /login) envoie le lien de
  réinitialisation du broker Laravel (60 min, un usage) ; `/reset-password?token=…&email=…`
  choisit un nouveau mot de passe et **révoque toutes les sessions**. La réponse de
  `POST /auth/forgot-password` est la même que l'adresse existe ou non. Le mail est en
  français et pointe sur le SPA (`FRONTEND_URL`, défaut http://localhost:3000). Sans SMTP :
  `php artisan workless:reset-password <email>` imprime un lien valide. `User` implémente
  `CanResetPassword` — le broker était configuré et la table existait, rien ne le branchait.
  Routes `/auth/forgot-password` + `/auth/reset-password` (docs/api.md : 81 routes).
- Tests : `PasswordResetTest` (6), pages vitest (5), + entrée doc.

## [1.2.6] - 2026-12-27

### Fixed
- **Le tableau de bord ne déconnecte plus sur une erreur réseau.** `dashboard/layout.tsx`
  effaçait le token et renvoyait sur `/login` dès que `/auth/me` échouait — un 500, un 429,
  une coupure réseau fermaient la session en plein travail. Seul le 401 ferme désormais la
  session (déjà traité par le client API, `lib/api.ts`) ; toute autre erreur affiche un
  écran « L'API n'a pas répondu » avec un bouton **Réessayer** (`refetch`). Trois tests
  vitest (500, 429, Réessayer qui ramène le shell) — et le e2e `assistant-settings` qui
  tombait sur `/login` n'est plus flaky.
- **L'énumération d'email au register ne confirme plus le compte.** « The email has already
  been taken. » → phrase neutre (« Ces informations ne permettent pas d'ouvrir un compte… »)
  + test.
- **`og:image` ne pointe plus sur `localhost:3100`.** Sans `metadataBase`, Next prenait le
  port du serveur de build (celui du harnais e2e). `metadataBase` lit `NEXT_PUBLIC_SITE_URL`
  (défaut `http://localhost:3000`) — build arg `Dockerfile.frontend` + compose, `.env.example`.

### Changed
- **En-têtes** : nginx `server_tokens off` + `fastcgi_hide_header X-Powered-By` ; Next
  `poweredByHeader: false` ; **CORS restreinte** via `backend/config/cors.php`
  (`CORS_ALLOWED_ORIGINS`, défaut : web `:3000`, webview Tauri `http://tauri.localhost` /
  `tauri://localhost`, vite dev `:1420`) — plus d'`Access-Control-Allow-Origin: *` ;
  compose + `.env.example` + `CorsPolicyTest` (2) + origines des harnais e2e (3100, 4173).
- **Docs** : compteurs README / AGENTS.md / docs/desktop.md (36 tests e2e, 16 desktop) ;
  `WORKLESS.md` §11-§12 (roadmap semaines 1-3 et checklist initiale) retirés.

## [1.2.5] - 2026-12-26

### Fixed
- **Le sommaire et le rail disent le même numéro.** Le rail numérote ses dix sections dans
  l'ordre de la nav ; les mastheads en imprimaient d'autres : « 09 — système » deux fois
  (Clés d'API et Analytics), Queue en 08, Analytics en 09. Corrigé : Clés d'API 08,
  Queue 09, Analytics 10. Et la page Workflows, seule sans masthead (un `h1` `text-2xl` à
  l'ancienne), ouvre maintenant comme les neuf autres (03 — moteur, meta workflows) ; la
  recherche et Importer / + Créer partagent une même rangée.
- **La 404 est française et au papier du site.** `app/not-found.tsx` : eyebrow « 404 —
  rien ici », h1 serif, deux liens (accueil, tableau de bord). Avant : la page blanche
  anglaise de Next.
- **`public/` garde un `.gitkeep`.** Le retrait des cinq SVG du scaffold vidait le dossier,
  et l'image Docker tombait sur `COPY --from=build /app/public ./public` (`/app/public:
  not found`). Le dossier existe à nouveau.
- **`nesbot/carbon` 3.17.0** — deux advisories publiées le 26/12 (< 3.17.0 : PKSA-b3p7-s4gx-q5h5
  medium, PKSA-nd2j-dhbc-377c low) ; `composer audit` est muet.

### Changed
- **Titre, description et Open Graph en français.** `Workless — Workflow Engine` /
  `Open-source workflow automation engine` → `Workless — chaque exécution laisse une
  trace`, description FR, `openGraph` (locale fr_FR) ; image OG 1200×630
  (`app/opengraph-image.png`, recadrée du cover).
- `public/` : les cinq SVG du scaffold Next (`file.svg`, `globe.svg`, `next.svg`,
  `vercel.svg`, `window.svg`) supprimés — aucun n'était référencé.

## [1.2.4] - 2026-12-26

### Fixed
- **Les versions affichées ne mentent plus.** La landing disait encore `v0.4.1` sous le CTA
  final — la passe « chiffres » de la 1.2.2 avait raté cette ligne — et le Login du desktop
  disait `v0.1.0 · pupitre` depuis toujours. Les deux lisent maintenant `package.json` :
  la version ne peut plus vieillir avec un bump.
- **Le bloc « installer » est atteignable au clavier sur téléphone.** En 390 px le `<pre>`
  des deux commandes défile horizontalement (354 px de contenu pour 308 px de colonne) sans
  `tabindex` — axe `scrollable-region-focusable`, serious. `tabIndex={0}` sur le bloc, et le
  spec a11y gagne un test sur la landing (viewport 390) qui tient aussi la version égale au
  paquet.
- `docs/design.md` : la table des effets citait `DecryptedText` (fichier supprimé en
  6e7593a) ; ajout de `GlyphBackground` / `Aurora` et des primitives `Rise` / `DrawIn` /
  `Sparkline` (1.2.3), plus la note sur le contraste que axe ne peut pas calculer sur la
  landing (overlays décoratifs) et la borne du champ de glyphes (alpha 0.10 hors survol).
- **Desktop 1.1.4** : même correction de version sur le Login (bundle signé refait).

## [1.2.3] - 2026-12-25

### Added
- **Le mouvement se voit.** Le hero de la landing arrive par ligne (22 px, 700 ms) ; la
  bande-trace se dessine segment par segment au scroll (`DrawIn`, scaleX, le segment d'échec
  en 850 ms) ; trois sparklines animées sur le Cockpit web — volume 14 j, taux de succès
  cumulé, durées (`Sparkline`, tracé par stroke-dashoffset) ; le Cockpit desktop arrive en
  deux `Reveal` décalés ; le panneau d'étape du Builder desktop glisse à la sélection
  (x 16 px, 240 ms).
- `Rise` / `Sparkline` / `DrawIn` dans `motion.tsx` ; `prefers-reduced-motion` les coupe
  comme le reste du vocabulaire.

## [1.2.2] - 2026-12-25

### Fixed
- **La landing dit ses vrais chiffres.** Le carré sous « Installer » était figé à v0.4.1 :
  18 types d'étapes, 69 routes d'API, 367 tests — la mesure à v1.2.1 est **22 / 79 / 635**
  (2 677 assertions). `WORKLESS.md` §7 : specs Playwright desktop **8 sur 3** (la 1.2.1 a
  ajouté `builder.spec.ts`). (#231)

## [1.2.1] - 2026-12-24

### Fixed
- **Builder desktop : le panneau d'étape défile.** La carte était compressée par le flex
  (`.card { overflow: hidden }`) : sur 5 champs, 3 étaient coupés sans moyen d'atteindre les
  autres. `flex-shrink: 0` sur les cartes du panneau → l'aside défile (1097 px de contenu
  pour 621 px visibles, mesuré).
- **Builder desktop : la palette parle humain.** Libellés lisibles (HTTP Request, Email,
  SQL (lecture), Lire la boîte…), et les deux déclencheurs (Webhook, Schedule) en tête — ce
  ne sont pas des runners, donc absents de `/api/steps/types` (les seuls types que
  `DispatcherJob::TRIGGER_TYPES` accepte).
- **Builder desktop : un formulaire pour les types que le serveur ne décrit pas.**
  `schedule` → champ « Quand (cron) » avec aide ; `database_query` → Dataset (select) +
  Row limit ; `webhook` → « Rien à configurer : le moteur génère l'URL ».
- **Builder desktop : bouton « + Étape »** dans le panneau — il ramène la palette (avant, il
  fallait cliquer dans le vide pour la retrouver).
- **Erreurs de validation lisibles** (desktop) : un 422 affiche les messages des champs
  (`errors`) au lieu du seul « Validation failed. ».

### Added
- **e2e desktop : `builder.spec.ts`** — 4 tests : formulaire + valeur relue après
  rechargement, type sans fields → JSON expliqué, `schedule` cron + `webhook` sans JSON, et
  le parcours webhook → Enregistrer → Déployer → Exécuter → `completed`.

## [1.2.0] - 2026-12-24

### Added
- **Un langage de mouvement pour le web** (`motion ^15`, `MotionProvider` →
  `MotionConfig reducedMotion="user"`) : `Reveal` (6 px + fondu, 420 ms), `Stagger`
  (45 ms entre enfants), `CountUp` (compteur sur ressort, chiffres tabulaires, fr-FR —
  adapté du Number Ticker de Craftwork / Magic UI, licence conservée). La landing ouvre
  en deux temps puis les neuf blocs de la bande défilent ; le tableau de bord compte ses
  deux figures ; chaque navigation remonte de 4 px en 180 ms (`dashboard/template.tsx`,
  `.page-enter`) ; le point du statut `running` respire à 1,8 s — seul état animé en
  boucle. `prefers-reduced-motion` coupe tout ; `docs/design.md` gagne la table Motion et
  ses règles.
- **Le desktop branche enfin `motion`** : `MotionConfig reducedMotion="user"`,
  `CommandPalette` qui entre *et sort* (`AnimatePresence` dans `Shell`), pastille
  `running` avec un point qui respire (1,8 s), `prefers-reduced-motion` étendu.

## [1.1.2] - 2026-12-24

### Added
- **Un job CI `audits`** : `composer audit` + `npm audit --omit=dev --audit-level=high` sur le
  frontend et le desktop — une vuln high connue ne peut plus passer en silence (CI à 10 checks).

### Fixed
- **Builder desktop : un formulaire par type.** Le panneau d'étape ne montrait que
  « Config (JSON) » ; il rend maintenant les champs que le runner décrit
  (`GET /api/steps/types`) — libellé, aide, requis, select/textarea/number/password — et
  garde « Éditer la config brute (JSON) » pour le reste. Un type sans description reste en
  JSON, avec un mot d'explication.
- **`league/commonmark` 2.10.15 → 2.11.4** (advisory medium PKSA-pfdn-kcbw-n4m7, 32 KB de
  Markdown qui épuisent un `memory_limit` de 128 M — Laravel l'embarque pour les mails
  Markdown). Trouvé par le job `audits` dès son premier run vert.
- **`es-toolkit` 1.47.1 → 1.54.0** (via `recharts` 3.11.3) : `npm audit` signalait une vuln
  high (GHSA-mc5p-3gj7-h877). `npm audit --omit=dev` : 0 vuln ; tsc 0, 66 tests vitest, lint, build OK.

## [1.1.1] - 2026-12-24

### Security
- **Le pack d'audit ne transporte plus les identifiants des étapes.** Le document embarque la
  définition épinglée (`steps[].config`) et le lien de partage signé le sert sans compte :
  `api_key`, `bot_token`, `webhook_url` et en-têtes `Authorization` voyageaient avec le lien.
  `App\Support\SecretRedactor` masque la valeur des clés porteuses d'identifiant (`api_key`,
  `*_token`, `*_secret`, `*_password`, `webhook_url`, `headers`… → `[redacted]`) dans
  `auditDocument()` (HTML + page partagée), le JSON `/audit` et `snapshot()` (`step_results`,
  `logs`, `workflow_version.definition` — donc `/api/executions/{id}` et les frames SSE). (#224)

### Fixed
- **Le document d'audit parle français et lit les heures et les jours.** `readableDuration()` :
  `4 j 17 h` au lieu de `6787 min 13 s` ; le blade mappe les statuts sur les mots de l'app
  (terminé, échec, terminé avec erreurs…) — l'énumération JSON reste pour les machines. (#225)

## [1.1.0] - 2026-12-24

### Added
- **Une suite e2e pour le desktop** (`desktop/e2e`, Playwright + axe, lancée dans le job e2e) :
  le build `vite` réel est servi et branché sur un backend sqlite de test ; login → Cockpit →
  Workflows, mauvais mot de passe, et les trois règles a11y (`html-has-lang`, `label`,
  `form-field-multiple-labels`) sur login, Cockpit et Workflows.
- **Un bouton « Tester » dans le panneau Moteur de l'Assistant** (`POST /api/assistant/settings/test`) :
  un prompt court passe par le transport décrit par le formulaire (agent, clé provider ou env)
  et l'admin lit la latence, la réponse ou le refus exact — avant d'enregistrer un réglage qui
  n'échouerait qu'à la première vraie question. Même règle de clé vide qu'à l'enregistrement
  (la clé stockée part), admin seulement, rien n'est sauvé. Présent dans le web et l'app desktop.

### Changed
- **Timeout par défaut du step `ai` : 60 s → 180 s** (`AiRunner::resolve`, describe du builder,
  `docs/steps.md`). Un modèle local lent ne meurt plus en `cURL error 28` sans que personne
  ait posé `timeout`.
- Les templates IA (`ai-triage`, `approval-publish`, `runs-digest`) posent `timeout: 300` dans
  leur étape `ai`.

## [1.0.1] - 2026-12-24

### Changed
- **Documentation réalignée sur l'arbre 1.0** (#222) : compteurs (18 controllers, 19 models,
  55 migrations, 78 routes, 33 tests Playwright, 9 checks CI, 6 alertes), vraies clés de templates
  dans le README, noms des services compose, keyring/updater dans `docs/desktop.md`, note
  « contract frozen » dans `docs/api.md`, `desktop` comme second client dans `architecture.md`.

### Fixed
- **Le desktop parle français à son tour.** `statusLabel` lit `STATUS_LABELS` (en attente, en cours,
  en pause, terminé, terminé avec erreurs, échec, annulé, ignoré) — la pastille du Cockpit, des
  Runs et du RunDetail affichait « completed with errors » ; `fmtDuration` gagne heures et jours
  (un run en pause 72 h lit `3 j 0 h` au lieu de `4320 min 0 s`) ; le Cockpit affiche `brouillon`
  / `actif` via `workflowStatusLabel` (#223).

## [1.0.0] - 2026-12-23

**The `/api` contract is frozen.** From this tag on, a breaking change to `/api` is a major
version (`docs/RELEASING.md`); additions keep landing in minor releases.

### Fixed
- **Les badges d'approbation parlent français.** `approvals/page.tsx` still printed the raw
  English enum (Approved, Rejected, Expired, Cancelled, Pending) in the history table;
  `APPROVAL_STATUSES` + `APPROVAL_LABELS` now live in `status-styles.ts`, with tests.
- **La page Queue parle français.** Priority cards (High/Default/Low), Pending/Reserved/
  Delayed, `Retry All` / `Forget All`, `page x of y`, the `confirm()` texts and the error
  toasts were still English on a French-only client.

### Changed
- README: **78 routes** `/api` (measured with `route:list`, was 72).
- WORKLESS.md: numbers re-measured — 628 tests / 2 638 assertions, 65 vitest (frontend),
  15 vitest (desktop), 33 Playwright on 15 specs.

## [0.25.0] - 2026-12-23

### Added
- **The desktop token lives in the Windows Credential Manager.** `keyring` (windows-native)
  backs three Rust commands (`keychain_set`/`keychain_get`/`keychain_delete`, service
  `app.workless.desktop`); the webview keeps a localStorage mirror so `getToken()` stays
  synchronous and rehydrates it from the vault before the first render. A cleared
  localStorage no longer signs you out while Windows still holds the token.

## [0.24.1] - 2026-12-23

### Fixed
- **The approvals screen reads names that exist.** `GET /api/approvals` and `/approvals/pending`
  now carry `workflow_id`, `workflow_name`, `step_label`, `requested_at`, `responded_by` and
  `note`, appended by `ApprovalRequest` over the stored row's relations (`execution.workflow_id`,
  `execution.workflow.name`, `step.label`, `created_at`, the approver's name, `response_note`).
  History used to print `#undefined` for the workflow and `Approval` for every step (#219); the
  desktop reads the same fields, so it is fixed at the source too.
- **Statuses speak French.** `STATUS_LABELS` (en attente, en cours, en pause, terminé, terminé
  avec erreurs, échec, annulé, ignoré) feeds the stamp, the executions filters, the run-detail
  step rows, the compare page and its divergence banner — `completed with errors` in the middle
  of a French sentence is gone.
- **A duration with hours and days.** One `formatDuration` in `lib/format.ts` replaces four
  copies; a run paused 72 h on an approval gate reads `4 j 17 h` instead of `6787 min 13 s`.

## [0.24.0] - 2026-12-23

### Added
- **A contrast guard over ten dashboard pages.** `e2e/a11y.spec.ts` runs axe `color-contrast` on
  every main screen of a fresh workspace — not just the builder — so a token that dips under AA
  fails the suite (`--color-faint` is read on every page; #71717a measured 4.12:1).

### Changed
- **The README cover and demo gif wear Noir.** `docs/cover.html` is re-tokenised and re-rendered
  (627 tests / 78 routes, measured); `docs/demo.gif` is recaptured from the running stack — login,
  dashboard, workflows, builder, executions, run detail, analytics — 7 frames, 430 KB (was 5.8 MB).
- **The web client wears « Noir ».** The "Ledger" look (serif display, rust accent, square
  corners) is replaced by the monochrome dark system: zinc ground `#09090b`, surface `#111113`,
  hairlines at 8 %/18 % white, `#fafafa` ink with two greys, Geist + Geist Mono, a
  white-on-black primary action, statuses as a 6px dot or a thin word, radius 6px. `--color-faint`
  sits at `#82828b` (5.22:1) because `#71717a` measured 4.12:1 and axe refused 19 nodes on the
  builder. `docs/design.md` is the reference. (#217)
- **The audit document follows the same palette.** `audit.html` — the self-contained file an
  execution exports — was still on the Ledger colours (serif, rust, 7px square stamps), so a run
  no longer matched the screen it came from; it now uses the Noir tokens, a 6px dot for status
  and the same table heads (the print inversion is kept).

## [0.23.1] - 2026-12-23

### Fixed
- Réglages → Mises à jour : l'état « À jour » garde un bouton *Re-vérifier* (après
  un premier check on restait sans bouton).
- `desktop/src-tauri/Cargo.toml` rejoint la version de l'app (était resté à 0.2.0).

## [0.23.0] - 2026-12-23

### Added
- **In-app updates (`tauri-plugin-updater`)** — the same loop as the Hermes desktop app:
  at launch (once per session) Workless checks the latest GitHub release and sends a native
  notification when a newer version exists; **Réglages → Mises à jour** shows the current
  version, *Vérifier les mises à jour*, the release notes, download progress, *Installer* and
  *Redémarrer maintenant*.
- Signed bundles (minisign key in `~/.tauri/workless.key`, never in the repo) and the
  `latest.json` manifest published with each release — `desktop/scripts/latest-json.mjs`
  writes it from the signed NSIS bundle.
- Desktop **0.3.0**.

### Changed
- `@tauri-apps/plugin-updater` + `tauri-plugin-updater`, capabilities `updater:default`,
  `process:allow-restart`; `bundle.createUpdaterArtifacts: true`.

## [0.22.0] - 2026-12-23

### Added
- **Workless Noir — the desktop client's v3 monochrome design (zinc).** Shell #09090b,
  canvas #0c0c0e, cards #111113, text #fafafa / #a1a1aa / #71717a, hairlines
  rgba(255,255,255,.08) + zinc-800, accent = white (no colour accent), selection
  zinc-900/80 with a 1px indicator, focus ring 1px zinc-600, inputs rounded-md, lucide
  icons 16px strokeWidth 1.5, film-grain layer, serif titles (Newsreader), Inter UI,
  JetBrains Mono data.
- Custom 44px titlebar (`decorations: false`): drag region, eight resize edges, window
  controls, `Workspace / Page` breadcrumb, Ctrl K access, **Lancer** button. Collapsible
  sidebar (240 → 56) with the workspace block, pending-approvals badge, scheduler
  daemon status (`daemon · Ns`) and user block.
- Reworked pages: Cockpit, ledger **Runs** (status rule, one primary action + `…` menu,
  skeletons), **RunDetail** (editorial header, clickable step ribbon, proof/share bar,
  steps as cards), **Workflows** + detail (row action menu, tabs, versions diff, webhooks),
  Approvals, Schedules, Queue, Analytics, Integrations, Keys, Assistant, Settings,
  Builder (dark React Flow, family-coloured nodes, inspector).
- `desktop/DESIGN.md` — the v3.1 spec: tokens, atoms, ergonomics, do/don't.
- Bundle fonts (`@fontsource-variable/inter|newsreader|jetbrains-mono`) and `motion`.

### Changed
- The desktop build is now **v0.2.0** (`Workless_0.2.0_x64-setup.exe` / `.msi`).

## [0.21.0] - 2026-12-23

### Added
- **Workless Desktop — the Tauri 2 client (v0.1.0, first release).** `desktop/`: a Rust shell
  (tray Ouvrir/Quitter, single instance, native notifications, app icon) around a React 19
  webview that speaks the same API as the web client — the desktop app is the main client, the
  web stays the browser one. Its own design (« papier & encre »: ink on paper, one encre bleue
  accent, hairlines, mono for data — no gradient, no blur, no theme switch). Every screen:
  Login (any instance), Cockpit, Runs + RunDetail (SSE live, cancel/retry/replay, pin, audit
  pack, share, compare, a run in its own window), Workflows + WorkflowDetail (steps, deploy,
  versions, diff, restore, export/import, templates, webhooks), Builder (React Flow canvas,
  inspector, reconcile save), Approvals, Schedules, Queue, Analytics, Integrations, Keys,
  Assistant (stream), Settings. Ctrl K palette; a native notice on a new failed run or a
  pending approval (30 s tick).
- **The desktop job in CI** (`windows-latest`): npm ci, tsc, vitest (13 tests), vite build,
  `cargo check` on the shell with its 7 plugins.
- **`docs/desktop.md`** and the desktop README.
- Attached to this release: `Workless_0.1.0_x64_en-US.msi` and `Workless_0.1.0_x64-setup.exe`.

## [0.20.1] - 2026-12-23

### Added
- **The alerting rules have tests, and a CI job that runs them.** `ops/prometheus/alerts.test.yml`
  holds scenarios evaluated by `promtool test rules` (the new `rules` job downloads promtool
  3.1.0). `promtool check rules` only parses the file — it said SUCCESS on three rules that could
  never behave as written.

### Fixed
- **A streamed answer is recorded as "not measured", not as 0 tokens.** `streamOpenAiCompatible()`
  never sent `stream_options.include_usage`, so OpenAI-compatible providers emitted no usage chunk
  and the runner stored a measured `0` instead of `null`. The request now asks for the usage
  chunk, and an answer with no usage chunk at all reports `null` — the 0.20.0 promise holds for
  every provider, not only Anthropic.
- **`WorklessRunsSlowingDown` could never fire.** `sum(rate(bucket))` dropped the `le` label:
  `histogram_quantile` returned NaN and `NaN > 30` is false. Both calls are now `sum by (le)`.
- **`WorklessNothingRunning` fired on a healthy instance.** `increase(...) == 0` was tested per
  status series, so one flat status (an old `failed` count) rang the alert while hundreds of runs
  completed; the LHS label also leaked into the alert. Now `sum(increase(...)) == 0` once.
- **`WorklessJobsFailing` went quiet after 15 minutes** while the failed job was still in
  `failed_jobs` (a gauge, read like a counter). It now alarms on the state:
  `workless_queue_failed > 0` for 15 min.
- **`GET /api/workflows/{workflow}/steps/{step}` answered 500 for everyone.** `apiResource`
  registered `show` with no method behind it (and `docs/api.md` listed the route).
  `StepController::show()` exists now, scoped to the workflow and the workspace.
- **The `http_request` refusal names its way out.** The guard returned
  `TargetAddress::privateMessage()` alone — no `WORKLESS_HTTP_ALLOW_PRIVATE` — while `ai`, `agent`
  and `email` go through `hostRefusal()` which appends the sentence.
- **The Assistant page says it can act.** « il ne modifie rien » was still on the screen where
  `run_workflow` / `cancel_execution` / `set_workflow_status` land as cards; the copy now says it
  reads and acts on request, and the e2e spec asserts it.
- **Two messages that lied.** The compare page showed the API's English 422 raw when no other
  successful run existed (now a sentence in French), and answering an approval that a cancel closed
  said "already been responded to" (now "was cancelled: the run stopped before anyone answered").

## [0.20.0] - 2026-12-22

### Added
- **The Assistant says what a question cost.** The provider already answered with `usage` and the
  Assistant dropped it: a message had a duration and a transport, never a price. `tokens_in` /
  `tokens_out` are now stored per answer and totalled per workspace in
  `meta.usage` of `GET /api/assistant/messages` — the page shows the total beside **Moteur** and
  each answer carries its own count. NULL means "not measured" (an agent CLI reports no usage),
  which is not the same as a free question, and the total counts only what was measured.
- **The Assistant answers as it writes.** `POST /api/assistant/messages/stream` returns the same
  stored exchange as the plain POST, as server-sent events: a provider's chunks arrive as `delta`
  events while the model writes, then `done` carries the question, the answer and the action. A
  25 s reply stops being a frozen screen. An agent transport cannot stream — it answers once, so
  the deltas never come and the page keeps its "réfléchit" bubble. `nginx.conf` disables fastcgi
  buffering on that path for the same reason as the execution stream.

### Fixed
- **The pagination spec no longer flakes.** `executions.spec.ts` creates 21 runs against a
  `QUEUE_CONNECTION=sync` backend, so every POST also executes the workflow: measured at 39.9 s
  alone against a 60 s default it failed once in two full-suite runs and passed alone every time.
  `test.setTimeout(120_000)` with the reason written beside it. Full suite after: 30 passed in
  4.0 min.
- **Logout and the 401 redirect have browser tests.** `e2e/auth.spec.ts` now drives the logout
  button (token cleared, `/login` back, the dashboard refuses to reopen) and a token the API
  refuses (401 clears it and returns to the form). The page's reaction to a live SSE frame —
  the "en direct" badge set by a snapshot, cleared by the final one — is held by
  `executions/[id]/page.test.tsx`. The browser-level live refresh stays out of e2e: `php artisan
  serve` is one process on Windows (`PHP_CLI_SERVER_WORKERS` does not fork there — measured: two
  2 s requests took 4.2 s), so an open stream blocks every request the test needs to send.

## [0.19.0] - 2026-12-22

### Added
- **A backup that is actually restorable.** `make backup` writes a `pg_dump -Fc` **and the
  `APP_KEY` the row was encrypted with**, in a `0600` file beside it, rotated; `make restore`
  stops the writers, refuses anything `pg_restore -l` cannot read, restores, migrates and
  restarts. A dump alone was a trap nothing warned about: integration credentials and Assistant
  provider keys restore as unreadable blobs under a different key, and nothing says so until an
  integration fails. Verified end to end — 111 043 bytes, 248 TOC entries, restored into a
  throwaway database with 29 tables and the same 11 workflows / 33 executions / 3 users /
  3 integrations as the source.
- **The scrape ships.** `docker-compose.ops.yml` runs Prometheus and Alertmanager on the stack's
  network, scraping `nginx:80/api/metrics`, with the five rules of `docs/operations.md` as code
  (`ops/prometheus/alerts.yml`) plus one for "Prometheus cannot reach the API at all". Alertmanager
  starts with a receiver that has no integration: the alerts are visible on :9093 and nothing is
  pushed until a webhook is named — it refuses to boot on an empty `url`, which is why none is
  guessed.
- **A pinned execution survives retention.** `POST /executions/{id}/pin` (optional `note`),
  `DELETE` to release it, and a button on the execution page. Retention is scheduled, silent and
  irreversible; the engine promises a run can be proven later, and a cron job was deleting exactly
  what it promised to keep. `--dry-run` now says how many pinned runs it would keep.

### Fixed
- **A schedule mutex could silence the scheduler for a day.** Every `withoutOverlapping()` in
  `routes/console.php` used Laravel's default window of 1440 minutes. A mutex is only released by a
  clean exit, so a container recreated mid-run left one behind and the command silently never ran
  again. Observed on the shipped stack: `workless:heartbeat` had last run 19 hours earlier, its
  mutex still had 4 h 48 to live, and `workless_heartbeat_timestamp` read `0` — blinding the one
  alert that can see a dead scheduler. Each command now carries a window just above its real
  runtime (2 min for the two per-minute ones). Measured after the fix: heartbeat written within one
  tick, `time() - workless_heartbeat_timestamp` at 23 s.

## [0.18.1] - 2026-12-22

### Added
- _Nothing yet._

### Fixed
- **A manual run takes a bare string as input instead of crashing.** `POST /api/workflows/{id}/execute`
  with `{"input": "une phrase"}` handed a string to `ExecutionStarter::start()` and answered a
  `500 TypeError`. A scalar is now the payload itself, passed under `text` — the key the templates
  read — and a list is refused with a `422` on `input`. The contract is written in `docs/api.md`.
- **`{{input}}` inserts the step's text, not a JSON wrapper.** A prompt reading
  `Classe ce ticket : {{input}}` used to receive `{"text":"Le serveur renvoie des erreurs 500…"}` –
  braces, quotes and escapes the model had to see through. When `text` is the whole payload it is
  now rendered as the text it holds; once a step has merged its own data into the bag, the
  structure is kept, so a prompt about rows still receives them.
- **A provider key no longer follows the vendor.** Saving the Assistant with a blank key field kept
  the stored key and only looked at it through `api`, never through `api.provider`: switching the
  select from Anthropic to Gemini carried the Anthropic key to Google's endpoint on the next
  question. The key is now kept only when the provider is unchanged; the same rule applies to the
  agent, where a token pasted for the CLI must not travel to a custom bridge URL.
- **Leaving a backend leaves it for real.** `PUT` with `backend: env` wrote the backend and left the
  previous block in the row, encrypted key included, and `has_api_key` kept reporting it. Saving a
  backend now drops the other one and names it in `cleared`.
- **The v0.18.0 engine panel is documented.** The README's Assistant section explains the three
  backends and the two key rules, `WORKLESS.md` lists `/assistant/settings`, both `.env.example`
  files carry `GEMINI_API_KEY`, and `AssistantService`'s docblock no longer claims the assistant
  cannot act.

## [0.18.0] - 2026-12-20

### Added
- **The Assistant is no longer one transport.** A workspace picks its own engine from the
  dashboard: an agent (Hermes or Claude Code CLI, or an HTTP bridge) or a provider key —
  Claude, GPT, Gemini, or any OpenAI-compatible endpoint. The instance's
  `WORKLESS_AGENT_*` stays the default. Settings live per workspace, admins write them,
  keys are encrypted at rest and write-only. `WORKLESS_ASSISTANT_ENABLED` remains the
  master switch; a provider key answers without `WORKLESS_AGENT_ENABLED`.
- **`ai` gains a `gemini` provider** — Google's OpenAI-compatible endpoint, default model
  `gemini-2.5-flash`, `GEMINI_API_KEY` when no key is set. Also offered by the Assistant's
  key mode.

### Changed
- **The WhatsApp step now defaults to the self-hosted bridge.** Workless is self-hosted, and the
  Cloud API asks every member for a Meta Business app, a number that is not already on WhatsApp
  and template approval — a wall for a homelab. The bridge only asks for a URL (a gateway you
  run: whatsmeow, Baileys, your own). `cloud` is unchanged and still supported: set
  `provider: cloud` on the step. The builder select lists the bridge first, default included.

## [0.17.1] - 2026-12-18

### Fixed
- **The SMTP mailer no longer leaks from one workspace's run to the next.** Laravel's
  `MailManager` caches a mailer per name and `EmailRunner` rebuilt `mail.mailers.integration`
  under one fixed name — in a long-lived queue worker the next run reused the first one's
  mailer, host and credentials included. Seen live: a workspace whose SMTP integration points
  at `host.docker.internal` failed with the previous workspace's host in the error.
  `EmailRunner` calls `Mail::forgetMailers()` before building the mailer;
  `EmailRunnerMailerCacheTest` runs two hosts in a row and asserts each dials its own.
- **A transform's result is readable by the next step.** `TransformRunner` returns `result` — and its own help in the builder says "L'étape suivante lit le résultat sous `result`" — but the dispatcher merges only `data` at the root of the next input, so `{{result}}` stayed literal after a transform (seen live: `upper` → `format "Hello {{result}} …"` printed `Hello {{result}} …`). The runner now also returns `data: ['result' => …]`; `TransformChainingTest` runs the chain through the dispatcher.
- **A connection failure no longer prints the URL that holds the credential.** Guzzle's message
  ends with ` for <request url>` — for Telegram that URL is the bot token, for Discord and Slack
  the webhook URL (the credential itself), and the messaging runners, `AiRunner`, `ImageRunner`,
  `AgentClient` and `FailureNotifier` copied `$e->getMessage()` into the step error and the log
  line verbatim. Seen live: a Telegram timeout wrote `…/bot<id>:<token>/sendMessage` into the
  run. `App\Support\ConnectionFailure::summary()` keeps the cURL line only.
- **A condition has one evaluator, and an unknown operator is false — never a guess.** Two
  places read conditions with their own, smaller operator list. The `loop` exit select offered
  four of the six comparisons the runner always read (`>=` and `<=` were hidden, and
  `docs/steps.md` promised the full `condition` list while the switch knew six). And a
  connection's `condition_expression` fell through to `==` for any operator its match did not
  list: `600 >= 500` on a gated edge was false, `contains` was false, with no error and no log.
  `App\Support\ConditionEvaluator` now answers for the `condition` step, the `loop` and
  `DispatcherJob::evaluateCondition`; both selects offer the same list, and an operator nobody
  implements is false. (#204, #205)

## [0.17.0] - 2026-12-18

### Added
- **The phone viewport is tested, and the docs stop pretending it is not.** The shell has
  adapted under `md` since the Ledger rebuild (the sidebar becomes a scrollable index strip),
  but nothing loaded the client below 1280 px and `AGENTS.md` still claimed no responsive
  layout existed. `e2e/mobile.spec.ts` runs at **390×844**: the index scrolls to its last
  section, and none of the ten dashboard pages pushes the document wider than the screen.
  The builder stays a desk screen — documented, not tested. 14 specs / 29 tests. README now
  says the client is French-only and the builder is desktop (both deliberate).
- **A schedule is covered end to end.** The browser suite never ran the one trigger
  that has no client in front of it: the due check had PHPUnit tests, nothing went
  cron row → due → dispatch → run against the real server. The e2e environment has no
  scheduler ticking, so `schedule.spec.ts` ticks it itself — one `php artisan
  schedule:check` in the same SQLite file, with `QUEUE_CONNECTION=sync` — then reads
  the run (`triggered_by: schedule`, `completed`) and the schedule's `last_run_at`.
  13 specs / 27 tests.

### Changed
- **The starter templates are the ones we actually run.** The eight generic starters
  (`slack-notify`, `daily-report`, …) are replaced: **`saas-health-telegram`** (schedule →
  `/up` → error branch → Telegram), **`deploy-smoke-test`** (webhook → 60 s → `/up` →
  Telegram), **`quote-followup`** (webhook → 3 days → if still not accepted → Telegram),
  **`sonarr-episode`** (webhook → `eventType = Download` → Telegram), **`ai-triage`** (ticket →
  local model → Discord), **`approval-publish`** (draft → human approval → publish →
  Telegram), **`runs-digest`** (schedule → executions dataset → local model → Telegram),
  **`github-release-discord`** (webhook → `action = published` → Discord). Each description
  says what has to be filled in. The URL probes use the **error edge** (a non-2xx is a failed
  step) instead of a condition a failing request would never reach.
- **The `code` step refuses to run without its sandbox.** With `WORKLESS_CODE_STEP_ENABLED=true`
  and no `WORKLESS_SANDBOX_URL`, the runner used to fall back silently to the bundled
  `node:vm` script in the worker — which shares the worker's filesystem and network and is not
  a security boundary. It now answers an explicit error naming both variables; accepting that
  fallback takes `WORKLESS_CODE_STEP_VM_FALLBACK=true` (default false). The compose stack sets
  `WORKLESS_SANDBOX_URL` and is unaffected.

### Fixed
- **The condition panel offers every operator the runner reads.** The select listed 5 of them
  (`==`, `!=`, `>`, `<`, `contains`) — `>=`, the one a health probe needs, could not be picked
  from the builder, though the runner has always supported it, along with `<=`, `not_contains`,
  `starts_with`, `ends_with`, `is_empty`, `is_not_empty`. The `in_array` pair stays out: its
  value would have to be an array and the field is text. `StepRunnerTest` walks the offered
  list and fails if one returns false on a true case.
- **Export actually exports something import can read.** Three "Exporter" entry points existed
  and none produced a file that could come back: the list menu fetched `/steps` with a bare
  `fetch` (no bearer token → no steps, and never any edge), the builder's canvas dump wrote node
  ids as edges while `import` wants `source_step_index`/`target_step_index`, and the "Exporter en
  template" button navigated to `/dashboard/workflows/{id}/export` — a page that does not exist.
  All of them now download `GET /workflows/{id}/export` (`workflowsApi.export`), the shape
  `import` accepts; the dead button is gone.
- **A manual run reaches the worker again.** `ExecutionStarter` dispatches `onQueue('high')`
  (a manual run from the builder, the CLI, the assistant), and the compose worker listened
  only to `--queue=default`: the execution stayed `pending` for ever and nothing in the logs
  said why. The worker now listens to `--queue=high,default,low`; README and WORKLESS.md say
  the same. Webhooks, schedules and approvals dispatch to `default` and were never hit.
  `QueueWorkerCommandTest` pins the compose line and both docs.

## [0.16.0] - 2026-12-16

### Fixed
- **A rejected approval closes its run out.** `respond(rejected)` marked the run `failed` and left
  `duration_ms` at the value the pause had written; it now recomputes the duration and clears the
  cursor, the same way the expiry and the reaper do. A rejected run's duration is no longer
  understated in the metrics. (follow-up to #195)

### Added
- **The `code` step runs in its own container.** `sandbox/`: a Node `vm` behind one HTTP door
  (`POST /run`, `GET /health`), as a compose service with no route anywhere — the `sandbox`
  network is `internal`, the root filesystem read-only, `cap_drop: ALL`, `no-new-privileges`,
  128 MB / 0.5 CPU / 128 pids, a 256 KB body cap and a 30 s timeout. `CodeRunner` posts to
  `WORKLESS_SANDBOX_URL` (the compose stack sets `http://sandbox:3000`); without that service
  it falls back to the bundled `node:vm` script on the worker, which is not a boundary. The
  step stays opt-in (`WORKLESS_CODE_STEP_ENABLED`). CI builds the image and calls `/run`.

## [0.15.0] - 2026-12-16

### Fixed
- **Cancelling a paused run closes its approval.** `POST /executions/{id}/cancel` marked the run
  `cancelled` and left the `ApprovalRequest` `pending`: a later Approve resumed the cancelled run
  and ran the rest of its graph, and once the request expired `workless:reap` turned the cancelled
  run into a failure with the webhook and the threshold. Cancel now writes `cancelled` on the
  request (with `responded_at`), `respond` answers `422` when the run is no longer `paused`, and
  the reaper only expires requests whose run is still waiting on them. The approvals page shows a
  **Cancelled** badge. (#195)
- **A pending approval always carries its deadline.** Only the dispatcher wrote `expires_at`;
  the demo seeder — and any direct `create()` — did not, and the reaper only looks at rows that
  have a deadline, so the seeded run waited for ever. The model writes it on creation
  (`WORKLESS_APPROVAL_TTL_HOURS`, 72), and a migration backfills pending rows created without one.
  (#196)
- **An approval nobody answers expires.** A paused run used to wait forever: no `expires_at`, the
  reaper ignored `paused`, no alert mentioned it — one unanswered request was one run asleep, and
  only the approvals page showed it. Every request now carries `expires_at` (creation +
  `WORKLESS_APPROVAL_TTL_HOURS`, 72); past it `workless:reap` fails the run with the reason,
  writes a `warn` line, rings the failure webhook and counts it towards the threshold; answering
  an expired request is refused with the same outcome. Existing pending rows are backfilled from
  their creation date. (#190)
- **Notification webhooks no longer follow a redirect.** Slack, Discord, Telegram and WhatsApp's
  send branch still used the default HTTP client: `allow_redirects` true, address judged once and
  then resolved again. They all go through `Outbound::client()` now. `http_request` keeps its own
  client, which pins the checked address with `CURLOPT_RESOLVE`. (#192)
- **A threshold armed without a webhook no longer burns its window.** Without `failure_webhook_url`
  the rule fired, stamped `failure_threshold_alerted_at` and sent nothing — 60 minutes of silence
  nobody could see. Now the crossing writes a `warn` line in the run's own log and leaves the
  window open: adding the webhook later makes the next failure ring. (#178)
- **Half a threshold is a validation error.** `failure_threshold_minutes` alone was accepted,
  stored and inert (`evaluate()` returns when the count is null). The pair is now `required_with`
  each other — one without the other answers `422`; the builder stopped sending a window without
  a count too. (#179)
- **A run paused at an approval blocks a version restore.** The guard listed `pending` and
  `running` only; restore deletes every step and `resume_step_id` is `nullOnDelete`, so a paused
  run came back with a null cursor and restarted from the top, in silence, on a graph it never
  started with. `paused` is in the guard, and the docs say out loud that a run reads the live
  graph (its pinned version is the record). (#177)
- **Rotating a key no longer resets its rate-limit window.** The limiter bucketed by key id, so a
  throttled caller got a fresh window by rotating the secret it was given. `api_keys.rate_bucket`
  is copied across rotations; a throttled key stays throttled. (#180)

## [0.14.1] - 2026-12-14

### Security
- **A redirect is no longer an address the guard never judged.** `HttpTargetGuard` checks the URL
  that was *written down*; Guzzle follows `3xx` by default, so a legitimate public `base_url`
  answering `302 Location: http://169.254.169.254/…` walked straight past it. Every request to a
  member-supplied address now goes through `App\Support\Outbound` (`allow_redirects: false`) and
  treats a `3xx` as a failure: `ai` (OpenAI-compatible and Anthropic), `image` (A1111, compatible
  endpoints, and the image URL a compatible server hands back), the WhatsApp `bridge`, the `agent`
  HTTP transport, and the failure webhook. `http_request` already did this.
- **The headers browsers need are sent.** `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer` and `Permissions-Policy` on every API response (middleware
  `SecurityHeaders`) and on every page of the Next app (`next.config.ts`); the shared audit
  document — the one an outsider opens from a link — also carries a CSP
  (`default-src 'none'`, inline styles only, no framing).

### Fixed
- **A webhook can no longer be attached to a step of another workflow.** `exists:steps,id` is
  instance-wide; the store endpoint now refuses with `422` when the step is not in this graph. The
  route was an id-enumeration primitive and a run starting where the definition does not say.
- **An import refuses a cycle.** The connection endpoints have always refused one; the import
  inserted whatever JSON it was given, so a file was a documented way around the rule and produced
  a graph the dispatcher re-queues until the step budget kills it. Refused before anything is
  created, like every other import error.

### Dependencies
- `laravel/framework` 13.45.0 → **13.46.0**, `guzzlehttp/guzzle` 8.6.1 → **8.7.0**,
  `predis/predis` → **3.8.1** (quadratic RESP3 parsing, CPU DoS). `composer audit`: **no
  advisories**. `npm audit`: `cross-spawn` critical (argument injection on Windows) fixed →
  **0 vulnerabilities**.

### Tests
- `HardeningTest` (7) pins the four families above: a redirect is not followed by `ai` nor by the
  notifier, the headers are on the API and the audit document, the webhook refuses a foreign step,
  `Outbound` never allows redirects, and the audit document escapes a hostile log line.
  `WorkflowImportTest` (3): a two-node cycle and a self-loop are refused with nothing created, a
  linear import still works.
- Suite: **541 tests / 2 260 assertions** (540 passed, 1 skipped) on the bumped dependencies.

## [0.14.0] - 2026-12-14

### Added
- **The engine says how long its runs take.** `/api/metrics` now exposes
  `workless_execution_duration_seconds`, a Prometheus histogram over every finished run (buckets
  at 0.1 / 0.5 / 1 / 5 / 15 / 60 / 300 s, plus `_sum` and `_count`). Every other series answers
  *is it broken*; this one answers *is it worse* — the scraper can run `histogram_quantile` over a
  rate window and compare today's p95 with the same hour yesterday, without the engine storing a
  baseline. `failed` runs are excluded: their duration measures how long the failure took and
  would flatter the p95. `docs/operations.md` gains the fifth alert (`Runs are slowing down`) with
  the PromQL and the floor that keeps it from paging on 40 ms → 90 ms noise.

## [0.13.0] - 2026-12-12

### Added
- **A key is rotated, not revoked-then-recreated.** `POST /api/keys/{id}/rotate` mints a new key
  with the same name, ceiling and expiry and deletes the old one **in the same transaction**, so
  there is no window where an external caller has no key at all — the reason people keep a
  compromised key alive. The plaintext comes back once, `rotated_from` names the old id, and an
  expired key answers `422`: the caller decides, they do not inherit a dead contract. The keys page
  carries a « Faire tourner » action next to « Révoquer ».

- **A signed webhook is driven end to end, by a spec that signs with its own crypto.** The only
  entry point with no client in front of it was covered at the PHPUnit level only, where a fake
  request cannot catch a signature computed over the wrong bytes. The new Playwright spec registers
  a workspace, creates a workflow and a webhook, arms the secret, and POSTs the raw body with an
  `X-Workless-Signature` built by Node's `createHmac` — asserting `401` unsigned, `200` signed, the
  run's `input_data` carrying the payload, and the same `Idempotency-Key` replaying the same
  execution instead of creating a second run. 12 specs / 26 tests.

- **The failure threshold is armable, not just available.** `failure_threshold_count` and
  `failure_threshold_minutes` shipped API-only in 0.12.0 — a capability nobody could reach from
  the product. The **Alertes** popover now carries the two numbers (N échecs en X minutes),
  disabled until a URL is armed, with the sentence that says what the second event is:
  `workflow.failure_threshold`, at most once per window. The button itself reads `Alertes 4/45m`
  when a threshold is set, so the state is visible without opening the popover, and clearing the
  URL clears the threshold with it — a recap with nowhere to land is noise.

## [0.12.0] - 2026-12-11

### Added
- **The comparison says which field moved, not just that one did.** Two 40-key objects side by side
  are two blobs to eyeball at 2am; `input`/`output` now carry a `changes` block next to the two
  payloads: the engine walks both documents together, descends maps into `key` and lists into
  `[i]`, prunes equal subtrees, and reports each leaf that moved as
  `{path, kind: changed|added|removed, left, right}` with both values reduced to one scalar capped
  at 120 characters. 50 lines max, `truncated: true` past that. The compare page renders it as a
  small table under the two panes.
- **A run whose worker died stops pretending to be alive.** Nothing moved a `running` row back to a
  terminal status, so a worker killed mid-step (deploy, OOM, restart) left a ghost: it held one of
  the workflow's `max_concurrent` slots until every later run failed with *"check for an execution
  left running"*, it froze the version history (`POST …/versions/{v}/restore` refuses while any
  `pending`/`running` exists), it counted as active in the analytics forever, and it never alerted,
  because the failure webhook only fires on a transition to `failed`.
  `workless:reap` (scheduled every 5 min) makes that transition: `running` without a heartbeat for
  `WORKLESS_REAP_MINUTES` (30 — above the 540 s step budget, so a slow step is never killed) or
  `pending` past `WORKLESS_REAP_PENDING_MINUTES` (60) becomes `failed`, with an explicit message, a
  `warn` line in the run's own log, and the workflow's failure webhook. `--dry-run` lists without
  writing.

- **A workflow that keeps failing says so once, not forty times.** One webhook per failed run is a
  bug to debug; the same one every twenty minutes is a workflow nobody fixed, and the useful signal
  is the rate. `failure_threshold_count` (≥ 2) + `failure_threshold_minutes` (default 60) on the
  workflow arm a second event on the same channel, `workflow.failure_threshold`, with the window, the
  count and the last run's coordinates — evaluated on the run that crosses it, so there is no sweep
  to schedule. One alert per window (`failure_threshold_alerted_at`): forty failures do not send
  forty messages. `null` leaves the per-run alert exactly as it was, and a reaped ghost counts like
  any other failure.

- **A schedule that stopped firing stops hiding.** `schedule:check` dispatches what is due; nothing
  said what was due and never happened, and a dead schedule looks exactly like a working one.
  `workless:schedule-health` (hourly at :05) counts, per active schedule, the occurrences the cron
  owed since `last_run_at` — schedule timezone, 2-minute grace for the current tick — stores
  `missed_since` / `missed_count`, logs a `warn`, and with `--notify` sends `schedule.missed` on the
  workflow's webhook, at most once per six hours. Firing again clears the measurement. Limit stated
  in the docs: if the scheduler itself is dead, the command does not run either; that gap is the
  heartbeat's job.

- **A dead scheduler is visible from outside.** No process can report its own death, so
  `workless:heartbeat` (every minute) writes the time of the last tick into the cache and
  `GET /api/metrics` exposes it as `workless_heartbeat_timestamp`; the alert
  `time() - workless_heartbeat_timestamp > 300` lives in the scraper. Needs a cache store shared
  with the scheduler (Redis in the shipped stack). `docs/operations.md` documents that gauge and
  the four alerts worth arming — scheduler dead, queue backing up, jobs failing, nothing running.

## [0.11.0] - 2026-12-10

### Added
- **A failed run stops being silent.** Each workflow can name one webhook — `failure_webhook_url`
  plus `failure_webhook_format` (`generic`, `slack`, `discord`) — and the engine calls it once
  when a run fails, with the audit coordinates: run id, workflow, pinned version, the step that
  failed with its label and type, and the error message, plus a link to the run. The builder's
  top bar carries an **Alertes** popover (armed = ochre bell), so it is configured where the
  workflow is read, not in a settings page nobody opens.
  - Fire-and-forget by design: an unreachable endpoint writes a `warn` line into the run's own
    log and never changes the run's outcome.
  - The URL is a member-supplied address, so it goes through the same target guard as every
    step — a notification endpoint on the private network needs `WORKLESS_HTTP_ALLOW_PRIVATE`.
  - Only `failed` is announced, not `completed_with_errors`: an error port did its job, and
    alerting on a handled failure teaches people to mute the channel.
  - One call per run: a retried job cannot ring the same bell twice.

### Fixed
- `docs/api.md` claimed the workflow update took a PATCH; the route is a `PUT` (the example
  now says so, and `rev` is documented as optional).
- README announced 69 API routes; the measured count is 71.

## [0.10.0] - 2026-12-10

### Added
- **The comparison shows the data, not just that it moved.** `same_input` / `same_output` said
  a step's payload changed; it never said how. Both payloads now travel with the comparison and
  the row expands into two panels — `#156` on the left, `#157` on the right — so an at-2am
  reader sees `{"amount":12}` against `{"amount":13}` and stops guessing.
  - Sent only when they differ: repeating an identical payload would double a response that
    already says `same`.
  - Capped at 4 KB per side with `truncated: true`, because one runaway step output must not
    turn an incident page into a download.
  - The values are the canonical-JSON render, the same bytes the `same_*` flags compare.

### Changed
- The comparison table's last column is **Données** (`entrée ≠` / `sortie ≠`); the old "Sortie
  same/changed" column only spoke about half the question.

## [0.9.1] - 2026-12-10

### Added
- **The comparison names the definition it is comparing.** When two runs used different
  versions, the warning banner now carries a link straight to the diff of those two pinned
  definitions, with both already selected on the history page. The two halves of the audit
  story finally meet: "these runs diverged at step 4" and "here is what the graph changed
  between them" are one click apart instead of two pages and a mental jump. The comparison
  payload carries `workflow_id` for it; without a pinned version on either side, no link is
  offered.

## [0.9.0] - 2026-12-10

### Added
- **The API keys page: create, read the ceiling, revoke.** `GET/POST/DELETE /api/keys`
  existed and the per-key `rate_limit` arrived in 0.7.0, but nothing in the product
  reached them — a key could only be minted with `curl`, and no screen showed the
  number actually enforced. The system section now lists keys with the requested
  limit and the effective one (`rate_limit ?? the instance default`), creates a key
  with an optional expiry and ceiling, shows the plaintext exactly once in a box that
  says it will not come back, and revokes with confirmation. Admin-only, like the
  routes it calls.

## [0.8.1] - 2026-12-10

### Added
- **The version history page compares two versions.** The diff endpoint shipped in 0.8.0 was
  API-only; the page now lets you click two rows (the oldest becomes A, the newest B, a third
  click drops the oldest) and renders what changed: steps added and removed, a step's `label`,
  `step_type` and `config` keys with the value before and after, and the links that appeared
  or disappeared. The summary and the "positions do not count" note sit in the panel header so
  nobody re-reads a graph move as a behaviour change. Measured: from/to values at 4.97:1 and
  6.17:1 on the panel background, no horizontal overflow at 1440 px.

## [0.8.0] - 2026-12-10

### Added
- **Two pinned definitions can be compared field by field.**
  `GET /workflows/{id}/versions/{from}/diff/{to}` answers the second question of an
  incident — the run used version 3, the graph is now version 8: what changed? Steps added
  and removed, a step's `label` / `step_type` / `config` keys that moved (with both values),
  connections that appeared or disappeared, and a summary to print in one line. Positions
  are ignored on purpose: moving a node does not change what the run does, and a diff that
  shouts about it teaches people to close the diff. A version from another workflow is a
  404, not a diff against nothing.

## [0.7.0] - 2026-12-10

### Added
- **An API key carries its own ceiling.** The rate limits were per user, so a key —
  which has no user — fell into a bucket keyed on its token, at one instance-wide number:
  a leaked key could hammer the API until the process gave up, and two keys on one machine
  shared a quota that belonged to neither. `rate_limit` (requests per minute, 1–10000) is
  now set at creation, null meaning `WORKLESS_RATE_API` (120). Past it the request answers
  `429` with `Retry-After`, `X-RateLimit-Limit` and `X-RateLimit-Remaining: 0`, the message
  names the limit, and each key has its own bucket. Keys minted before the column keep the
  instance default, so nothing breaks.

## [0.6.1] - 2026-12-10

### Fixed
- **A replayed run no longer re-sends through a sub-workflow, and the payload no
  longer chooses the claim.** The effect namespace moved to
  `executions.effect_scope`: null for a run somebody started, the source's value
  for a replay, the calling step's key for a `sub_workflow` child (handed over
  through `InheritsEffectScope`, the `WorkspaceAware` contract for effects). The
  ledger stopped reading `_replayed_from` from `input_data`, which a webhook body
  writes — a client could name the namespace of its own claims (#155, #156).
- **`workless:purge-executions` deletes the effect claims it created.**
  `effect_claims` has no foreign key, so every successful send left a row that
  outlived its execution; the purge removes the ones older than the window and
  announces them in `--dry-run` (#160).
- **`GET /queue/failed` reads a bounded window.** It loaded the whole
  `failed_jobs` table — payloads and stack traces — filtered it in memory and
  paginated the collection, so the worker's memory followed the backlog the page
  exists to diagnose. The 1000 most recent rows are read, `meta.truncated` (and
  `failed_truncated` on `/queue/stats`) says when the view is partial, and the UI
  prints `N+` (#157).
- **Intégrations and Schedules tell the error instead of an empty state.** Both
  destructured `{ data, isLoading }`: a 500 drew every integration as
  disconnected with a `0 / 0` counter, and read as "Aucun schedule". The shared
  `QueryError` renders before the empty branch (#158).
- **`ai`, `email` and `agent` no longer dial a member's private address without a word.**
  The target guard covered `http_request`, `image`, `whatsapp_message` and the IMAP host;
  three runners still opened their own connection on a config field — `ai.base_url`,
  `email.host`, `agent.base_url` (http) — so a member could point them at the worker's own
  network. All three now ask `HttpTargetGuard::hostRefusal()` before dialling, and the
  refusal names `WORKLESS_HTTP_ALLOW_PRIVATE` for the instance that means to reach its LAN
  (#154).
- **An email attachment must be a file the engine produced.** `attach` accepted any path
  `is_file()` accepted — `/proc/self/environ`, the logs, another workspace's images on the
  same disk — and the recipient is a member's field too, which made the step a
  file-exfiltration primitive. The path is resolved and anything outside `storage/app` is
  refused, with the accepted root named in the error (#159).

## [0.6.0] - 2026-12-09

### Added
- **Reading a mailbox, with the password that already sends mail.** `mail_list`
  returns headers, a bounded excerpt and paging over filters (mailbox, sender,
  subject, since, unread); `mail_fetch` returns one message by uid — text body
  capped at 200 000 characters, attachments as **metadata only**, because a run
  is stored, replayed and read by an agent. No image change: the library speaks
  IMAP over a socket, so only `ext-zip` was added for composer. A missing
  integration is refused with the words that fix it, and the connection is
  incomplete with the field named (#127).

- **A replay no longer re-sends what already left the machine.** The steps that
  send — `email`, `slack_message`, `discord_message`, `telegram_message`,
  `whatsapp_message` — declare an outbound effect, and the dispatcher records a
  claim when the run succeeds. A replay (`POST /executions/{id}/replay`) runs on
  a copy with new step ids, so the key is the **root execution**, the step it was
  copied from and the pass: the claim is the source's, and the step is skipped
  with a reason naming the execution and the key. A retry after a failure still
  sends — the claim exists only after a success. `http_request` is deliberately
  out: a GET is not a write, and a workflow that writes over HTTP keeps that
  responsibility (#150).

### Changed
- **One address rule for every step that calls outside.** The judgement moved out
  of `HttpTargetGuard` into `TargetAddress`, shared by `http_request` (which still
  pins the addresses it checked), the IMAP host and the steps that open their own
  socket. `encryption: none` on a mailbox is only accepted for a private or
  loopback host, and that decision deliberately ignores the operator's opt-in
  (#127).

### Fixed
- **`image` and `whatsapp_message` can no longer ask for more time than a worker
  has.** Both read `timeout` from their config with no ceiling and were absent from
  `StepBudget`: 3600 s passed validation, the worker killed the run mid-step, and
  the message named neither the field nor the budget. They are bounded at every
  write surface (API, `PATCH`, import, `workless:validate`) and refuse again at run
  time, so a stored workflow that predates the rule is caught too (#144, #143).
- **The two mail steps obey the same budget.** `mail_list` and `mail_fetch`
  hand `config['timeout']` to the IMAP client, and the field is not in `describe()`
  — reachable only through the raw JSON editor, an import, or the workspace's
  integration, where no write surface validates it. Both are bounded now and both
  runners refuse before opening the socket (#151).
- **`ai`, `telegram_message`, `discord_message` and `slack_message` are bounded
  too.** Four steps read `timeout` from their config with no ceiling: 3600 s passed
  validation and the worker killed the run mid-step with a message that named
  neither the field nor the budget. They are checked at every write surface and
  they refuse again at run time, so a workflow stored before the rule is caught
  as well (#147).
- **`image` and `whatsapp_message` go through the address guard.** Both take a
  URL from the workflow author and called it without asking anyone — the `a1111`
  preset even points at loopback — which made them the request-forgery primitive
  `http_request` already refuses to be. They now consult `TargetAddress` at every
  hop: the image base URL, the result download, and the WhatsApp bridge (#145,
  #142).

## [0.5.0] - 2026-12-07

### Added
- **Two new step types: `image` and `whatsapp_message`.** Text to image through a
  local Stable Diffusion WebUI (no key), OpenAI, or any `custom` base URL that
  speaks the same route — the bytes are written to a configured disk and the output
  carries both the relative and the absolute path, so the next step can attach or
  link it. WhatsApp sends over the Meta Cloud API (official, business number) or a
  self-hosted bridge, and the panel says which is which rather than pretending
  they are the same thing (#135).
- **A step can name its own model endpoint.** `ai` was locked to three providers;
  it now takes `model` and `base_url`, so an OpenAI-compatible proxy or a local
  server works — and the image step uses the same idea (#135).

### Changed
- **The configuration panel is generated by the runners, not by a list in the
  client.** `ai` and `email` had drifted from their runners: the AI form knew three
  providers and no custom model, the email form had no attachments and no SMTP.
  Both render `describe()` — the schema the palette already uses — so a field a
  runner declares cannot be missing from the form (#135).
- **One empty state, and no colour in it.** Three pages had three different ones,
  two written in English; they share the masthead's shape now (index label, serif
  line, one sentence, one action) and use no colour: empty is neither an error nor
  a success (#135).
- **The client stopped leaking Tailwind's default palette.** sky, indigo, purple,
  cyan, emerald, amber, red and green are gone from `app/` and `components/`; a
  status uses `--color-ok`, `--color-brick`, `--color-ochre` or the one accent (#135).
- **A long `delay` no longer holds a worker.** Up to `WORKLESS_DELAY_INLINE` (30 s)
  the step sleeps in the process — that is cheaper than a queue round trip. Above
  it the run is **parked**: the step is written as `pending` with its wake time in
  `output_data._detached_delay`, the execution's `resume_step_id` points at it, and
  a new dispatcher job is queued for that moment. A one-hour wait costs a row and a
  delayed job instead of an hour of a worker; because the wake time is data and not
  a process, the wait survives a worker restart, and a job that wakes early puts
  the remainder back on the queue. A parked run stays `running`, so it still counts
  against `max_concurrent` — it is active, just not occupying a worker.
- **The 540 s ceiling on `delay` is gone.** It existed only because the worker had
  to sleep the wait (#128). `delay` now keeps a typo guard instead —
  `WORKLESS_DELAY_MAX`, 30 days — while the ceiling stays where it belongs:
  `http_request.timeout` and `agent.timeout`.

### Fixed
- **A step can no longer ask for more time than the worker has.** `WORKLESS_STEP_BUDGET`
  (540 s by default) bounds what a single step may request — `http_request.timeout`,
  `agent.timeout`. Above it the queue worker kills the process mid-step, and the run
  kept a signal message that named neither the field nor the number. The API answers
  422 with that sentence, `POST /workflows/import` refuses the whole file and names
  the step index, `workless:validate` reports it, and the runners refuse again before
  sending anything, because a stored workflow may predate the rule (#128).

## [0.4.2] - 2026-12-06

### Changed
- **Answering an approval gate is an admin's call.** `POST
  /approvals/{id}/respond` had no role check while eleven other sensitive writes
  did: any member could release a gate whose point is that someone authorises an
  effect (#126). The route now carries `role:admin` — a member still reads the
  pending list and still runs workflows, they just cannot answer for someone
  else. `RoleAccessTest` proves the 403 and that the gate stays `pending`.

### Fixed
- **A run resumed weeks later can be closed again.** `executions.duration_ms` was a
  32-bit integer — 24.8 days. An approval pauses a run for as long as the person
  takes; resume it after a month and the value overflowed, Postgres refused the
  UPDATE, and the execution could not even be marked `failed` (#126's CI found it
  through the new concurrency test, whose factory start date was random). The
  column is a `bigint` now; the test pins `started_at` instead of trusting faker.
- **Four pages no longer claim "nothing here" when the API failed.** `dashboard`,
  `workflows`, `queue` and the builder each rendered their empty state on a failed
  query — an empty canvas being the worst of the four, since it invites drawing
  over a workflow nobody read (#129). They share a `QueryError` block (alert role,
  the reason, a retry) shown before the empty branch; `history` and `compare`
  already rendered their error, and `schedules`/`integrations` go through a manual
  fetch with a toast, so they were left alone. Three unit tests on the component.
- **A run waiting for a concurrency slot is no longer killed for waiting.**
  `max_concurrent` requeued with `release(15)`, and each release spent one of the
  job's `$tries` — which carried a margin of ten, i.e. ~150 s. A workflow capped
  at one run therefore killed every run that queued behind a long one, with
  `MaxAttemptsExceededException` and nothing in the execution to explain it
  (#125). Waiting now re-dispatches a **new** job that carries its own
  `concurrencyWaits` counter (15 s apart, 240 tries = one hour), and the retry
  budget counts retries only: `1 + Σ retries`. When the hour is up the run is
  marked `failed` with a message that names the limit — a waiting run now ends
  with a reason or starts, never with silence.

## [0.4.1] - 2026-12-05

### Added
- **The builder keeps a way back into the last run.** The notification that
  announces an execution now opens it (#114), but it disappears; the toolbar
  keeps a "Dernier run" entry once this tab has started something, so the run —
  and the step that broke — stays one click away while you edit the canvas
  (#115).

### Fixed
- **A drag that never started no longer becomes a click.** A palette entry is
  both draggable and a button; a press that moved a few pixels without reaching
  the browser's drag threshold ended as a *click*, and the click path drops the
  step in the middle of the canvas — the "it landed far from my cursor" of #110.
  A press that travelled more than 3px now does nothing at all (keyboard
  activation is a click with `detail === 0`, so it is never filtered). The drop
  maths itself was proven exact first: the builder spec's tolerance goes from 60px
  to 8px, measured at two opposite corners, and passes.
- **A paused schedule stays paused.** `ScheduleSync` ran `updateOrCreate(...,
  ['is_active' => true])` on every step write, so pausing a schedule on the
  Schedules page and then saving the workflow (even a label change) re-armed it
  without a word (#123). An existing row now keeps the state a human gave it; only
  a row created by the sync starts armed.
- **A cron the scheduler cannot parse no longer arms a schedule.** The step form
  wrote `cron_expression` straight to the row, bypassing the `ValidCronExpression`
  rule the schedules API enforces: a four-field typo left an active schedule that
  never fired, and `last_error` — the only trace — was displayed nowhere (#122).
  The sync now validates, disarms the row, writes the reason into `last_error`,
  and the Schedules page shows that reason in `brick`. A parseable cron clears the
  complaint but does not undo a pause.
- **Connecting two nodes no longer requires luck.** The handle dot stays 7px, the
  area a pointer has to hit is 21px (an invisible `::before` margin), and
  `connectionRadius` goes from the default 20 to 32 so the nearest handle wins
  when a drop lands between two (#116).
- **A notification no longer covers the button it interrupts.** Sonner moves to
  the bottom-right: at `top-right` it sat exactly on "Sauvegarder" in the builder
  and swallowed the click (#117).
- **Running an unsaved canvas says what it will run.** An execution walks the
  saved graph, so clicking "Exécuter" with unsaved changes ran the previous
  version while the screen showed the new one. The button now warns and offers
  "Sauvegarder et lancer"; it no longer silently substitutes one topology for
  another (#113).
- **A notification opens the run it is talking about.** The builder said
  "Workflow en cours d'exécution…" and left nothing to click; a finished run
  announced `completed`/`failed` in a toast whose only payload was the status.
  Every run notification now carries an action that opens
  `/dashboard/executions/{id}`, and a failure says where to look — the step that
  broke is named on the run page (#114). One function for the three states
  (`lib/execution-toast.ts`), and the id is read **before** the poll clears it,
  which is the bug a toast with a link hides if you write it the obvious way.
- **An assistant message has its own rate limit.** A message is not an insert: it
  holds a PHP worker for 25 s to two minutes while an agent answers, yet it shared
  the `api-write` bucket sized for writes — sixty a minute meant sixty agents
  (#124). `POST /assistant/messages` is on an `assistant` limiter,
  `WORKLESS_ASSISTANT_RATE_LIMIT` (6/min per user); reading the thread stays on
  the generic bucket, since it costs nothing.

## [0.4.0] - 2026-12-05

### Added
- **The builder has a keyboard path.** The palette entries were draggable `<div>`s,
  so there was no way to add a step without a mouse: they are `<button>`s now, and
  a click or Enter drops the step in the middle of the canvas. A node announces
  `Étape <label>, type <type>` instead of its label alone, the page has a real
  `<h1>`, the icon-only back link is named, the workflow-name input and the
  scrollable palette are labelled, and "Exécuter" went from 2.46:1 to a legible
  ink on green — axe reported six violations on the page, it reports none (#20).
- **CodeQL on every push, pull request and week.** The JavaScript/TypeScript half
  of the repo is analysed with `build-mode: none`. CodeQL has no PHP support, so
  the Laravel API is not covered by it (#18).
- **22 browser tests across 8 specs.** The login and register forms are driven for
  real, and each page of the client asserts a number it computed against the API's
  own — workflow count, success rate, pending approvals, failed jobs, the schedule
  list (#32).
- **A run can be shared without giving anyone an account.** `POST
  /api/executions/{id}/audit/share` mints a signed URL (7 days,
  `WORKLESS_AUDIT_SHARE_DAYS`) that opens the audit document at
  `GET /api/audit/{id}` — the same self-contained HTML, no token, no login. The
  run's `share_secret` travels inside the link, so `DELETE .../audit/share`
  revokes **every** URL ever minted for that run at once, with no share table to
  keep in sync; a revoked link answers 404 like an execution that never existed,
  so it cannot confirm the run exists. The secret is hidden from every API
  payload. `AuditShareTest`: the link opens without a token, a tampered one is
  403, an expired one is 403, a revoked one is 404, another workspace cannot mint.
- The `schedule` step is a form instead of a JSON box: a frequency (minutes,
  hours, daily, weekly, monthly), the pickers that go with it — a real time
  input, a weekday or a day of the month — a sentence saying when the workflow
  will run, and the expression the scheduler reads. Custom mode keeps the raw
  field, with its five positions explained (#83).
- **The Assistant acts.** `hermes -z` returns text, not function calls, so the contract
  lives in the text: the agent ends its answer with one `workless` block, Workless parses
  it, executes it and stores the **real outcome** as its own message — execution id or
  refusal — which the page renders as a card with a link to the run. Three closed actions
  (`run_workflow`, `cancel_execution`, `set_workflow_status`), every id resolved inside
  the current workspace, the block stripped from what the user reads, and the example in
  the prompt uses id `0` so a model that parrots its instructions cannot start anything
  (tested). `WORKLESS_ASSISTANT_ACTIONS=false` keeps it read-only with a visible refusal.
  Proven with the real agent: "Lance le workflow #2" → "Je lance #2 Rapport du matin" +
  `Exécution #26 lancée`, and execution 26 really ran (`completed`, 2.1 s,
  `triggered_by=assistant`, both steps done).
  Two bugs found while proving it, both fixed: `WORKLESS_AGENT_MODEL` defaulted to
  `hermes`, so every CLI call sent `-m hermes` — a model that does not exist, exit 2 with
  nothing on stderr; and that message was on **stdout**, which the client threw away, so
  the error read "exited with code 2." and nothing else.
- **The agent is reachable from a container.** The transport is now an instance setting
  (`WORKLESS_AGENT_PROVIDER`, `WORKLESS_AGENT_BASE_URL`) instead of a per-step choice, so
  the Assistant and the `agent` step both use it. On top of that,
  `backend/scripts/hermes-bridge.mjs` exposes `hermes -z` as an OpenAI-compatible
  `/v1/chat/completions` on the host, which is what makes the CLI-only agent usable from
  the Docker image (no binary inside). The bridge is Node stdlib only, runs one agent at
  a time, passes the prompt as an argv entry, strips its own environment, kills on
  timeout, and takes an optional `BRIDGE_TOKEN`. `docker-compose.yml` maps
  `host.docker.internal` on Linux and passes the agent variables through.
  Proven end to end over real HTTP: bridge on the host, Workless pointed at it with
  `provider=openai-compatible`, and a question about the demo workspace answered
  `transport=http` in 24.9 s with the right step counts (3, 3, 3, 1).
- **An Assistant section, where you talk to the agent about this workspace.**
  `/dashboard/assistant` (sidebar entry) sends your question to the agent with the
  workspace as context: its name, its workflows (id, status, step count) and the last five
  executions with their error — so "why did the nightly run fail" needs no copy-paste. The
  conversation is stored per workspace **and per user** (one member does not read
  another's), and the next question carries the previous turns. It is read-only and the
  prompt says so, because an agent that claims it cancelled a run it only talked about is
  worse than one that answers "I cannot". Gated by `WORKLESS_ASSISTANT_ENABLED` in
  addition to `WORKLESS_AGENT_ENABLED`: the risks differ between a workflow starting an
  agent and a person reading an answer. `AgentClient` was extracted from the step so both
  share the transports, the stripped environment and the timeout — two copies would have
  drifted exactly on the part that matters. New endpoints: `GET/POST/DELETE
  /api/assistant/messages` (62 routes, `docs/api.md` up to date). Proved by
  `AssistantTest` (context, history, per-user isolation, clear, disabled) and
  `e2e/assistant.spec.ts`, which asks a question on the real page and finds the workspace
  and workflow names in the answer — then reloads and finds the conversation still there.
- **An `agent` step: a workflow can hand a task to an agent.** Two transports — `cli`
  (`hermes -z "<prompt>"` on the worker machine, the agent keeps its tools) and `http`
  (any OpenAI-compatible endpoint, `hermes proxy` included, which works from the default
  Docker image). Off by default (`WORKLESS_AGENT_ENABLED`), for the same reason as the
  `code` step and more: an agent runs commands. The contract is narrow on purpose — the
  prompt is an argv entry and never a shell string, no flag passes through from the
  workflow config, the child gets a stripped environment (PATH, HOME, Windows essentials)
  so the backend's keys are not inherited, and a timeout kills the process.
  `AgentRunner::describe()` feeds the panel, so the step configures itself like any other.
  Proven against the real binary, not a double: a one-step workflow run through
  `workless:run --wait` reached Hermes and stored `{"success":true,"text":"pong",…}` in
  28 s. `docs/agent-integration.md` states the seam, what is missing (no tool allowlist, no cost
  accounting, no streaming, no cancellation, no isolation), and how a second agent plugs
  in without touching the engine.
- **A CLI with exit codes.** `workless:types`, `workless:run` (with `--input`, `--workspace`,
  `--priority`, `--wait`, `--json`), `workless:logs` and `workless:validate`. `run --wait`
  exits 0 only when the execution completed, 1 when it failed, 2 when it could not start —
  the run is started through a new `ExecutionStarter` service, which the API controller now
  uses too, so the two cannot drift on the pinning step. `validate` reports every problem at
  once (unknown type, missing type, out-of-range connection, cycle) against an export file.
- **A runner can describe its own config.** `App\Services\StepRunner\DescribesConfig`
  is optional: `describe()` returns the fields the runner reads (`key`, `label`,
  `type`, `required`, `placeholder`, `help`, `options`), and the builder renders them
  with the same widgets as a built-in step. The endpoint normalises the contract — a
  field without a key is dropped, an unknown widget falls back to `text`, a `select`
  with no valid option becomes a text input (an empty dropdown accepts nothing).
- **Configured types are creatable from the UI.** The palette lists the instance's own
  step types under "Types de cette instance"; dragging one adds it, and the store now
  keeps an unknown type's name instead of rewriting it to `action`, so the canvas shows
  the generic card rather than a built-in action that lies about what will run.
- **Step types can be registered in configuration.** `config/workless.php` gains a
  `steps` map (`type => class-string`, also readable from `WORKLESS_STEPS` as JSON). The
  class is resolved through the container, so a runner may declare dependencies; a class
  that does not implement `StepRunnerInterface` fails at boot with the type and the class
  in the message, and registering an existing key replaces that type. `GET /api/steps/types`
  lists what the instance can execute and flags configured types with `built_in: false`.
- **The builder renders what it does not know.** A step type without a hand-written card
  is drawn as a generic node (dashed border, type in small caps) and its config is edited
  as raw JSON, with the parse error shown inline. No guessing a form for keys the panel
  cannot read. Proven end to end: `e2e/custom-step.spec.ts` registers a runner through
  the environment, creates a step, runs it to `completed`, then opens the builder and
  reads the type and the JSON editor back from the page.

### Docs
- **`docs/steps.md`**: every step type documented from the runners themselves — required
  and optional config keys with their defaults, what each one returns, how it fails, and
  the procedure to add a new type (including the three frontend maps that are still
  hand-written). Written by reading the code, not from memory: the condition operators,
  the transform operations, and the `loop` clamp (1–50) are the ones the runners
  actually implement.
- README gains a **Scope** section and `WORKLESS.md` a rewritten vision: the engine is
  generalist by construction, with no vertical assumed and no dated roadmap; orientation
  will be added progressively, from real use. The same section states what is *not*
  claimed today — plugin extensibility (step types are registered in code), a sandbox for
  the `code` step, hardened multi-workspace isolation.
- The README's own status table was stale on the browser suite: four specs now, not one.

### Added
- The frontend has a unit test runner: Vitest + React Testing Library
  (`npm test`, `npm run test:watch`), wired into CI next to `lint` and `tsc`.
  Three regressions are covered for real, no snapshots: every execution status
  the API can return has a badge class, the JSON block pretty-prints an object
  and renders `{}` for `null`, and `StepConfigPanel` renders the right fields for
  two different step types (#14).
- **Version history, and going back to it.** `GET /workflows/{id}/versions` lists
  the pinned definitions newest first with what each one contains, how many
  executions cite it, and which one is the live graph; `GET .../versions/{id}`
  returns the snapshot; `POST .../versions/{id}/restore` rebuilds the live graph
  from a past definition. Restoring never rewrites history: it pins the old
  definition again as a **new** version, so "v7 is v3 again" stays visible. It is
  refused with **409** while an execution is running, because a run walks the
  live steps and swapping them mid-flight would leave it half-old with no record
  of which. The workflow page now has a "Historique" action.
- Three importable recipes under `docs/recipes/`: an hourly uptime probe, a
  human-in-the-loop ticket flow and a nightly S3 export, each documented with the
  credentials it needs in `docs/recipes.md`. `RecipeTest` imports every file and
  asserts the graph it creates, so a recipe cannot rot (#9).

### Fixed
- **The builder was the last screen still floating.** The Ledger migration left
  shadows and blurs behind: the edge tooltip and the node menu carried
  `shadow-xl`/`shadow-md`, the modal scrim and the tooltip used `backdrop-blur`,
  and `AiNode` was still on hardcoded blue/purple borders with a `ring-zinc-900`
  focus ring — four `zinc-*` classes and a translucent panel, in a design system
  that has neither. Panels now separate by a rule and a step of surface, status
  ink comes from `nodeInk()`, and the last raw light button in the builder uses
  the kit's outline variant. Nothing floats, nothing glows.
- **`database_query` could read every workspace.** The step ran whatever `SELECT`
  the config carried, wrapped so it could not write — which answered writes and
  said nothing about *whose* rows: `select * from executions` returned every
  tenant's runs, `input_data` included (#58). It now answers three declared
  datasets (`executions`, `workflows`, `steps`) with the workspace injected by the
  runner, so no config can name another tenant's rows; it implements the same
  `WorkspaceAware` contract as `sub_workflow`, and a run with no workspace context
  is refused rather than shown everything. Free SQL survives for a single-tenant
  instance behind `WORKLESS_DATABASE_RAW_QUERY=true`, and the refusal names both
  ways out so an operator is not left guessing. The `sql-digest` template, the
  `nightly-export` recipe and the demo seed moved to `dataset`, and the README
  stops claiming an isolation it did not have.
- The Assistant could return a 504 for a run that succeeded. `POST
  /api/assistant/messages` holds the request for the whole agent run, and the
  two timeouts were written in two languages: `WORKLESS_ASSISTANT_TIMEOUT` is
  180 s, while nginx capped every path at 120 s. Past two minutes the browser got
  a gateway timeout, the backend kept waiting, **stored the answer**, and the
  user was told it had failed. `/api/assistant` now has its own location at
  300 s, and `AssistantTimeoutTest` reads `nginx.conf` and the PHP config and
  fails when the proxy stops waiting longer than the assistant — verified by
  breaking it on purpose (60 s → the test fails, naming both numbers).
- A `sub_workflow` step resolved its target globally: a member of workspace A
  could name a workflow in workspace B by id or by name and the engine
  dispatched it, running B's steps with B's integrations. The runner is now
  scoped to the parent execution's workspace, an id from another tenant answers
  exactly like an unknown id, an ambiguous name is refused, and a run with no
  workspace context sees nothing (#57).
- A `schedule` node in the builder never fired: its cron went into the step
  config while `workless:check-schedules` read a `schedules` table nothing ever
  wrote. Every step write now reconciles the workflow's schedule nodes with the
  rows — one row per node, carrying its `step_id` — so editing the cron moves
  the schedule, deleting the node removes its row, and a schedule created by hand
  on the Schedules page is never touched (#82).
- `docs/api.md` carries the full route index now (58 routes, method and path) and
  `DocumentationTest` fails, naming each missing route, when one is added without
  documenting it. The README had drifted to "55 routes" while the router served
  58 (#15).
- The builder's keyboard shortcuts were wired but invisible and untested: the
  Save button now advertises `Ctrl+S` in its title, and an end-to-end test
  asserts that `Delete` removes the selected node and `Ctrl+Z` restores it (#13).
- **A `condition` step routes on its result.** The dispatcher counted only
  `success` edges when it looked for starting steps, so the target of the "non"
  branch looked like a step nobody pointed at and ran on its own — every
  condition started **both** branches whatever the test said. The degree is built
  over every edge now, and the builder saves the false handle as an `error`
  connection. Graphs saved before this keep two `success` edges and cannot be
  migrated (`source_port` is null, so nothing says which is "non"): run
  `workless:audit-conditions` to list them and re-save each one (#86).
- **A cancelled run stops.** `POST /executions/{id}/cancel` only wrote a column:
  the worker already running never re-read the row, finished the remaining steps —
  `http_request`, `agent`, `sub_workflow` included — and then rewrote the verdict
  as `completed`. It stops before the next step now, and the status stays
  `cancelled` (#87).
- **A delayed retry gets the input its step had.** It restarted from the trigger
  payload, so `{{id}}` — filled by an upstream step — resolved to an empty string
  on the second attempt. It reads the step's recorded `input_data`, and rebuilds
  from the completed steps when there is no row (#88).
- **The worker no longer kills a job at 60 s.** `DispatcherJob` ran under
  Laravel's default timeout while `delay` sleeps and `agent` may legitimately
  spend 120 s: both were killed mid-run. It declares 600 s, and a job that comes
  back after a restart marks its completed steps as done so non-idempotent steps
  are not replayed (#90). `retry_after` is 660 s on every driver so the queue
  never hands out a job that is still running.
- **The failed-jobs page is scoped to the caller's workspace**, and "retry all"
  only touches the caller's own jobs. `failed_jobs` has no workspace column, so
  the workspace is resolved through the payload; a row that resolves to nothing
  is hidden rather than shown to everyone (#91).
- **`database_query` and `transform` write the keys their runners read.** The
  panel still offered `query` (free SQL, refused since datasets landed) and a
  `code` field the transform runner never read, so a step built in the canvas
  failed on its first run. It offers the dataset and the operation fields now (#89).
- **`workless:logs --json` exits 1 on a failed run**, like the text mode (#93),
  and three pages no longer render "Chargement…" or an empty state when the API
  answered with an error (#92).

### Added
- **`workless:audit-conditions [--json]`** names every condition whose false
  branch is still stored as a `success` edge — the graphs saved before 0.4.0 —
  and exits 1 so a script can react. Re-saving the workflow is what repairs it.
- **A horizontal two-finger swipe pans the canvas.** Chrome and Edge turn that
  gesture into history navigation unless an element claims the axis, which is why
  vertical panning worked and horizontal did not (#111).

## [0.3.0] - 2026-12-02

### Changed
- **The `code` step is now opt-in.** It runs user JavaScript in a `node:vm`
  context, which Node's own docs describe as a module-loading context and not a
  security boundary, inside a process that shares the container's filesystem and
  network. On a multi-workspace instance a workflow could therefore read another
  workspace's encrypted credentials. `WORKLESS_CODE_STEP_ENABLED=true` turns it
  back on, and the error message says why. A real sandbox is the next step.
- `docker compose up` seeds the demo workspace as soon as the schema exists, so
  the first load is a populated dashboard instead of an empty screen.

### Added
- `GET /executions/{id}/compare?with=N` compares two runs of the same workflow
  step by step (status, attempts, duration, whether the payload changed) and
  names the **first step where the two runs diverged**. The execution detail page
  has a "Comparer" action; by default it compares against the last successful
  run. Outputs are compared on canonical JSON because Postgres reorders jsonb
  keys.
- `GET /api/metrics`: Prometheus text format with counts per status, queue
  depth, schedule activity and whether the code step is enabled. Aggregate only
  — no workspace names, no workflow names, no payloads. `WORKLESS_METRICS_ENABLED=false`
  disables it.
- `.github/dependabot.yml` opens small weekly PRs for npm, Composer and GitHub
  Actions — minor and patch grouped, majors on their own — instead of one
  hand-audited dependency bump before a release, and CI runs on each one (#17).
- `php artisan workless:demo` now seeds the rows the graphs implied: a daily
  `Schedule` on "Rapport du matin", a `WebhookTrigger` on "Triage des demandes"
  and a Slack `Integration`. The schedules, integrations and webhook panel were
  empty on a fresh install although the seeded graphs opened on a trigger node;
  `DemoSeedTest` asserts all three (#35).
- `docs/audit.schema.json` publishes the `workless.execution.audit/v1` pack as a
  JSON Schema, and `AuditSchemaTest` validates a real pack against it. A tool can
  now parse the audit export without reverse-engineering it, and bumping the
  `schema` string without publishing a new file fails the suite (#16).

### Fixed
- The executions list paginated in the API but not in the UI: it showed the real
  total and rendered only the first page, so runs past the twentieth were
  unreachable. Prev/next follow `current_page`/`last_page`, keep the active
  filter, and reset to page 1 when the filter changes (#21).
- `per_page` was accepted unbounded on five endpoints: `?per_page=1000000` asked
  the database for every row. A shared `perPage()` helper clamps it to 1-100 and
  falls back to the default on 0 or negative values (#23).
- `code` steps never worked under Docker: the backend image shipped no `node`,
  so every sandbox run failed with `sh: node: not found`. The runtime image now
  bundles Node and CI smoke-tests the binary so it cannot regress (#26).
- 50 of 53 API routes had no rate limit: only login, register and the public
  webhook were throttled, so an authenticated client could loop `execute` and
  grow the queue without bound. Every authenticated route is now throttled
  (120/min per user) and the four work-creating writes are capped at 60/min
  (#31).
- The SMTP integration was saved by the UI under `email_smtp` but read by the
  resolver under `smtp`, so a connected SMTP server was silently ignored. The
  UI now uses `smtp`, existing `email_smtp` rows are migrated, and the
  integrations list exposes `used_by_step_types` so an orphan type is visible (#28).
- A schedule with an unparseable `cron_expression` or an unknown `timezone` was
  accepted and listed as active, then failed silently on every tick. Both are
  now validated at write time (422), and `schedule:check` records the error on
  the schedule and exits non-zero instead of swallowing it (#27).
- A step with an unknown `step_type` was accepted and stored, then failed the
  whole run mid-flight with `No runner registered for step type: ...` — after
  earlier steps had already run. `step_type` is now validated against the
  runner registry (plus the two trigger types) at create, update and import,
  and an import with an unknown type is rejected atomically (#12).
- The page was declared `lang="en"` while the whole interface is in French, so
  a screen reader read every label with English phonetics; it is `fr` now. The
  schedule, workflow and integration dialogs also had `<label>` elements with
  no matching `id`, leaving eight inputs without an accessible name. Each label
  is now bound to its control, and an axe Playwright test on `/login`,
  `/dashboard/schedules` and `/dashboard/integrations` guards both (#33).
- The docs contradicted themselves: `docs/api.md` said 50 routes while the
  README said 53 and the app serves 55, and the README quoted a test count that
  no longer matched a fresh run. The route count is stated once (55) and checked
  by `DocumentationTest`; the volatile test counts are gone rather than drifting
  (#34).
- Connecting an integration validated nothing: any non-empty JSON object was
  accepted, encrypted and listed as connected, then failed at run time. The
  `connect` endpoint now validates the per-type schema for the types it knows
  (required keys, no unknown keys, values must be scalar) and stores any other
  name as a free-form named credential — the shape `http_request` already
  resolves — which the integrations list flags as unused via
  `used_by_step_types` (#29).
- Per-step retry backoff used `usleep()` inside the queue worker, pinning one
  worker for up to 65 s per failing step. The backoff now releases the job to
  the queue with the attempt counter persisted, so the worker stays free
  between attempts; the sync queue (the repo's default) sleeps instead of
  releasing into the void, the resume cursor lives in its own `resume_step_id`
  column instead of the run's `input_data`, and the job budget is derived from
  the graph, with a `failed()` that cannot leave a run `running` for ever (#30).

### Changed
- Pagination defaults to **20 rows on every endpoint**. Four of them used to
  return 15; one page size is the simpler contract, and those defaults were
  arbitrary (#23).
- Added indexes on the foreign-key and status columns the list and detail
  queries filter and sort by (`workflows.workspace_id`; `executions.workflow_id`,
  `status` and `(workflow_id, created_at)`; `steps.workflow_id`;
  `execution_step_results` and `execution_logs` `execution_id`), so those
  queries use index scans instead of sequential scans (#19).

## [0.2.0] - 2026-12-01

Audit and replay. Full notes: <https://github.com/iruzen-dono/workless/releases/tag/v0.2.0>

### Added
- `GET /executions/{id}/audit`: one file per run (pinned definition, inputs,
  step results with attempts, logs), with no integration credential in it.
- `POST /executions/{id}/replay`: re-runs the definition the execution used,
  even after the workflow was edited. `retry` resumes the live graph at the
  failed step — they answer different questions.
- The executions list streams its active rows over SSE, so a run started from
  the builder stops reading `pending` without a reload.
- Healthchecks on backend, nginx and frontend; a one-shot `migrate` service.

### Changed
- `docs/cover.png` opens the README; repo description and topics describe the
  audit angle rather than a feature list.
- `main` is protected: four CI jobs must be green, no force push.

## 2026-11-30

### Added
- Workspace roles are enforced: `EnsureRole` (`role:admin`) guards workflow
  deletion/archival, deploy, integration credentials, webhook rotation and queue
  actions. Members keep read + run; a member hitting an admin route gets 403.
- Rate limiting on the anonymous surface: login (5/min per email + IP),
  registration (10/h per IP) and public webhooks (60/min per token + IP).

### Fixed
- The Schedules page and the "Importer" flow still used raw `fetch`, so they sent
  no token: schedules returned 401 and an import created an empty workflow. Both
  go through the authenticated client now.

### Security (PHP)
- `composer audit` reported **42 advisories across 10 packages** —
  `league/commonmark` (12), `guzzlehttp/guzzle` (9), `symfony/http-foundation`
  (6), `laravel/framework` (4), `symfony/routing`, `mailer`, `http-kernel`,
  `guzzlehttp/psr7`, `symfony/mime`, `league/flysystem`. Nothing had ever checked
  this side: the local `composer` shim is broken, so only the npm tree was
  audited. `composer update --with-all-dependencies` takes the tree to
  **0 advisories** (Laravel 13.45.0).
- `config.platform.php` is now pinned to `8.3.31`. The update first ran in a
  PHP 8.4 container and produced a lockfile that refused to boot on the PHP the
  Docker image ships (`Your Composer dependencies require >= 8.4.1`); the pin
  keeps resolution on the version we actually deploy.

### Added (audit & replay)
- `GET /executions/{id}/audit` downloads the proof of a run as one file: schema
  `workless.execution.audit/v1`, the pinned definition, the inputs, every step
  result with its attempts, and the logs. No integration credential is ever
  resolved into it.
- `POST /executions/{id}/replay` re-runs an execution **with the definition it
  used**. `retry` resumes the live graph from the failed step; `replay` proves
  the old run again even after the workflow was edited. The engine executes live
  steps, so the pinned definition is materialised into a throwaway draft workflow
  in the same workspace and the new run executes that copy.
- The execution page gains both: a "Pack d'audit" download and a "Rejeu à
  l'identique" action next to the existing retry.
- The executions list now streams the runs that are still active, so a run
  started from the builder stops reading `pending` without a reload.

### Contributor onboarding
- The `Makefile` was written for one developer's machine: it killed `node.exe`
  with a Windows `taskkill`, started host servers next to the containers, and its
  `test` target only ran the backend. Rewritten around Docker (`up`, `down`,
  `logs`, `migrate`, `demo`, `test`, `test-backend`, `test-frontend`, `e2e`,
  `fmt`, `fmt-check`), no platform-specific command left.
- `composer setup` installed `vite` and built a Laravel skeleton in `backend/`;
  `composer dev` ran `pail`, `vite` and `queue:listen` — none of which is this
  project. Both now do what they say, and `composer demo` seeds the demo data.
  `composer.json` no longer calls itself `laravel/laravel`.
- **Pint is now enforced**: `backend/pint.json` (Laravel preset), a
  `pint --test` step in the backend job, and the whole backend formatted once.
- `CODE_OF_CONDUCT.md` added (Contributor Covenant 2.1).
- `.env.example` no longer carries the unused Reverb block; the backend one uses
  the credentials the compose stack actually publishes.
- CONTRIBUTING explains that `php artisan test` needs a PostgreSQL and gives the
  SQLite override that a fresh clone was verified with (192 tests, 71 s).

### Added (demo)
- `php artisan workless:demo` creates a demo workspace: three workflows, 23 runs
  spread over seven days (17 completed, 3 failed, 2 partial), step results and
  logs for each, and one approval waiting for a human. Idempotent by default,
  `--fresh` rebuilds it. A fresh `docker compose up` used to land on an empty
  dashboard with an analytics page full of zeroes.

### Added (live view)
- `GET /executions/{id}/stream` streams one execution as server-sent events: a
  `snapshot` frame whenever the status, a step result or a log line changes, a
  `ping` comment every 10 s, and an `end` frame when the run reaches a terminal
  status (or after 120 s). The execution page subscribes with a plain `fetch`
  reader — bearer header included, so no token in the URL — and shows an
  "en direct" badge while frames arrive. nginx disables fastcgi buffering for
  that path only; without it the events would be held until the connection
  closed. The detail page used to render the single snapshot it fetched on load.

### Fixed (integrations)
- The integrations page was **inert, then broken**. `integrations` was written by
  its controller and read by no runner, so a user "connected" Slack and every
  Slack step still asked for a webhook by hand; on top of that the web client
  posted the flat body `{"webhook_url": …}` where the endpoint validates
  `{"config": {…}}`, so every connect answered `422`. Both are fixed.
- An `IntegrationResolver` now merges the workspace credentials under the step
  configuration at run time, for every entry point: Slack and Discord webhooks,
  Telegram bot token + chat id, an `smtp` integration driving a dedicated mailer
  (so the workspace's own server is used without touching the app config), an
  `openai`/`anthropic` key for AI steps, and any credential named by a step
  (`"integration": "github"` becomes a bearer header). Anything the step sets
  explicitly still wins, and a workspace never reads another workspace's
  credentials.
- The builder shows which integration will be used when one is connected, so the
  empty credential fields are not a mystery.

### Fixed (versioning)
- `Execution.workflow_version_id` named the last *deployed* version while
  `DispatcherJob` always runs the live steps: edit a deployed workflow and the
  execution cited a definition it never executed. A `WorkflowSnapshot` service now
  pins the graph at dispatch time (webhook, schedule, sub-workflow and manual
  runs alike) and mints a version only when the steps or connections really
  changed — moving a node or renaming a step does not. Two definitions are
  compared through a hash that ignores layout, because Postgres reorders jsonb
  keys and a naive comparison mints a version on every run.
- Deploying or executing a workflow with **no steps** was accepted (`201`) and
  produced an empty `completed` run. Both now answer `422`.

### Security
- Next.js 16.2.9 → 16.4.6 plus the transitive fixes `npm audit fix` could apply:
  `npm audit` reported 2 critical, 15 high and 15 moderate advisories, including
  a critical one in `next` itself. The tree is now at 0 vulnerabilities, with
  `tsc`, `build` and the Playwright suite still green.

### Fixed (Docker)
- `docker compose up` produced a stack that could not write: no `DB_CONNECTION`
  was passed, so Laravel fell back to SQLite inside the container and every
  insert failed on a read-only file. `DB_CONNECTION`, `CACHE_STORE` and
  `SESSION_DRIVER` are now defined once in a shared `x-app-env` anchor used by
  the API, the worker and the scheduler — the scheduler had no database at all.
- The images copied the host tree, so `COPY frontend/ ./` overwrote the Linux
  `node_modules` and `npm run build` died with exit 127. Added `.dockerignore`.
- Nothing created the schema, so a fresh `up` answered 500 on every write. A
  one-shot `migrate` service runs first and the PHP services wait on it.

### Added (suite)
- Playwright smoke test: register → template → builder renders 3 nodes → drag a
  step from the palette → save → reload → 4 nodes, and the API agrees. It runs in
  CI against the standalone build the Docker image ships.
- `v0.1.0` released with notes; the README carries a release badge.

## 2026-11-29

### Added
- The web client authenticates: `src/lib/auth.ts` owns the token, `request()`
  attaches it to every call, a 401 clears it and returns to `/login`, and the
  dashboard shell loads the real user from `/auth/me` (it used to print a
  hardcoded name). Login and register now call the API instead of redirecting
  blindly; logout revokes the token server-side.
- `loop` actually iterates: the dispatcher re-arms the body it reaches through
  success edges, places the decision after each pass, and stops on
  `max_iterations`, a 50-pass hard cap, an exit condition or an empty body.
  `execution_step_results.pass` records how many passes ran (migration included).

### Fixed
- The client sent no `Authorization` header at all, so every dashboard page was
  an empty state behind a fake login form (issue #2).
- The sidebar linked to `/dashboard/settings`, a page that does not exist.

## 2026-11-28

### Fixed
- The builder never persisted topology: a step added on the canvas carried a
  client id (`node_<ts>_<rand>`) that was sent to `/steps/NaN`, and
  `step_connections` was never written. Saving is now a reconcile (create,
  update, delete, then diff connections with id translation).
- A `schedule` step was executed like an action, so every scheduled workflow
  failed on step 1 with `No runner registered for step type: schedule`. Trigger
  types are now one constant used for entry resolution and dependency checks.
- Messaging, SQL, sub-workflow and file steps had no node type in the builder,
  so a template using them rendered an invisible node.
- The Analytics page was hardcoded sample data on gradients; it now reads real
  aggregates. `GET /analytics/summary` computes counts, success rate, average and
  median duration, a zero-filled daily series and the top workflows.
- Unauthenticated API calls without an `Accept` header returned 500
  (`Route [login] not defined`) instead of 401 JSON.
- `next.config.ts` now emits `output: "standalone"`, which the frontend image
  copies — without it the image build could not succeed.
- The code step no longer hardcodes a Windows Node path; `WORKLESS_NODE_PATH`
  defaults to `node` on `PATH`.

### Added
- Eight starter templates with a catalog-integrity test (no cycle, no orphan
  step, no unknown type, instantiable).
- Connections accept and persist `type` (`success` / `error`); a duplicate edge
  is a 409 and an edge closing a cycle is a 422.
- `docs/architecture.md`, `docs/api.md` (a recorded session), `CONTRIBUTING.md`,
  `SECURITY.md`, issue and PR templates, `.gitattributes`, `.editorconfig`.

### Removed
- Four ad-hoc scripts (`scripts/e2e_test.py`, `test_auth.sh`, `test_code_runner.py`,
  `test_e2e.sh`) that targeted a deleted local setup and duplicated the suite.
- `WORKLESS_RESEARCH.md` — a dated market note with unverified competitor claims;
  the maintained study lives in the author's vault.

## 2026-11-27

### Added
- Optimistic concurrency: `rev` on workflow reads, `409` on stale writes.
- Per-workflow `max_concurrent`, execution retention command.
- HMAC-signed webhooks and replay-safe `Idempotency-Key` deliveries.
- AI step that actually runs (OpenAI-compatible, Anthropic, Ollama), with a test
  proving the chain job → runner → persisted result.
- Discord, Slack and Telegram runners; read-only SQL, sub-workflow and file steps.
- Approval lifecycle tests (pause, approve, reject, double answer).
- Execution history with retry that resumes at the failed step, plus the detail
  page with the step timeline.

### Fixed
- Integration credentials were encrypted but never decrypted, so they were
  unusable.
- Scheduler was never registered; `schedule:check` now runs every minute.

## 2026-07-09 → 2026-07-16

### Added
- Initial Laravel + Next.js application, DAG engine, queue integration and the
  first README.
