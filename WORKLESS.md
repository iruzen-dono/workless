# WORKLESS — Moteur de Workflow Open-Source

## Vision
Workless est un moteur de workflow open-source et auto-hébergé : on décrit un graphe, il
l'exécute, et il garde la trace de ce qui a tourné. Le moteur est **généraliste par
construction** — aucun métier, aucune verticale n'est supposée. Les orientations viendront
progressivement, de l'usage réel, quand un workflow concret les demandera.

Il ne se présente pas comme un concurrent de Zapier ou de n8n sur le nombre d'intégrations :
l'écart est structurel et la course est perdue d'avance. Ce qu'il ajoute est la traçabilité
d'une exécution — quelle version a tourné, à quelle étape ça a cassé, avec quelles entrées,
et ce qu'il faut pour la rejouer.

**Acquis, et c'est le socle du généralisme** : un type d'étape peut être enregistré par
configuration (`config/workless.php`, clé `steps`, ou `WORKLESS_STEPS`). Il s'exécute, il
passe la validation, il apparaît dans la palette du builder et sur le canvas, et si son
auteur implémente `DescribesConfig` il obtient un vrai formulaire au lieu d'un JSON brut.
`GET /api/steps/types` liste ce que l'instance sait faire.

**Non acquis, à ne pas promettre** : l'écosystème autour de ces types. Pas de format de
paquet, pas de découverte, pas de commande d'installation, pas de bac à sable pour
l'étape `code`.

---

## 1. Stack Technique

### Backend — Laravel 13
| Technologie | Usage |
|-------------|-------|
| **Laravel 13** | API REST, Jobs, Scheduling, Auth |
| **PostgreSQL 16** | Données principales |
| **Redis** | Queue driver + cache |
| **Laravel Sanctum** | Auth + API tokens |
| **Node.js** | Steps `code` — service `sandbox` (conteneur dédié : réseau `internal`, root read-only, 128 Mo / 0,5 CPU, timeout 30 s) via `WORKLESS_SANDBOX_URL` ; sans ce service, repli `node:vm` dans le worker (pas une frontière) |

Temps réel : la page d'exécution consomme **`GET /executions/{id}/stream`** en
server-sent events (un frame par changement, fermeture au statut terminal). Pas de
WebSocket, pas de second service. `laravel/reverb` a été retiré : aucun
`config/broadcasting.php`, aucun canal, aucun client Echo — ne pas documenter de
WebSocket tant que rien n'est câblé.

### Frontend — Next.js 16
| Technologie | Usage |
|-------------|-------|
| **Next.js 16 (App Router)** | Frontend SSR + API routes |
| **Tailwind CSS 4** | Styling monochrome |
| **React Flow (xyflow)** | Builder visuel drag & drop |
| **TypeScript** | Typage strict |
| **shadcn/ui** | Composants UI de base |
| **zustand** | State management |
| **TanStack Query** | Server state + cache |

### Infrastructure
| Technologie | Usage |
|-------------|-------|
| **Docker Compose** | Déploiement one-command |
| **PostgreSQL 16** | Base de données |
| **Redis 7** | Queue + cache |
| **Nginx** | Point d'entrée HTTP devant php-fpm (`nginx.conf`) |
| **Sandbox (Node 22)** | Service `sandbox` du compose : le `code` step y tourne — réseau `internal` (aucune route), root read-only, `cap_drop: ALL`, 128 Mo / 0,5 CPU / 128 pids, corps ≤ 256 Ko, timeout ≤ 30 s ; `WORKLESS_SANDBOX_URL` (défaut `http://sandbox:3000`) |

---

## 2. Modèle de Données

```sql
-- === WORKSPACES & TEAMS ===
workspaces
  id, name, slug, description, created_at, updated_at

teams
  id, workspace_id, name, created_at

team_members
  id, team_id, user_id, role (admin/member), created_at

-- === WORKFLOW CORE ===
workflows
  id, workspace_id, name, description, status (draft/active/paused/archived)
  tags jsonb, created_at, updated_at

workflow_versions
  id, workflow_id, version_number, definition jsonb
  -- definition stocke le DAG complet : noeuds, connexions, config
  created_at

steps
  id, workflow_id, step_type (trigger/action/condition/delay/loop)
  config jsonb (params spécifiques au type)
  position_x, position_y (pour le canvas)
  label, created_at, updated_at

step_connections
  id, workflow_id, source_step_id, target_step_id
  source_port, target_port, condition_expression jsonb
  created_at

-- === EXECUTION ===
executions
  id, workflow_id, workflow_version_id
  triggered_by (manual/webhook/schedule)
  status (pending/running/paused/completed/failed/cancelled)
  started_at, completed_at, duration_ms, error_message text
  created_at

execution_logs
  id, execution_id, step_id
  level (info/warn/error/debug)
  message text, data jsonb
  created_at

execution_step_results
  id, execution_id, step_id
  status (pending/running/completed/skipped/failed)
  input_data jsonb, output_data jsonb
  started_at, completed_at, duration_ms
  attempt_number, error_message text

-- === INTEGRATIONS ===
integrations
  id, workspace_id, type (http/discord/telegram/slack/email/...)
  config_encrypted text, created_at, updated_at
  -- Les credentials sont chiffrés avec la clé de l'workspace

webhook_triggers
  id, workflow_id, token (unique), is_active
  last_called_at, created_at

schedules
  id, workflow_id, cron_expression, timezone
  is_active, last_run_at, created_at

-- === API KEYS ===
api_keys
  id, workspace_id, name, key_hash, last_used_at, expires_at
  permissions jsonb, created_at
```

---

## 3. Architecture API

**79 routes** sous `/api`, générées depuis l'application :

```bash
cd backend && php artisan route:list --path=api
```

Vue d'ensemble (le détail, méthode par méthode, vit dans [`docs/api.md`](./docs/api.md) — et un test vérifie que le tableau reste exact) :

```
Auth            POST /auth/register · /auth/login · /auth/logout   GET /auth/me
Workflows       GET|POST /workflows · GET|PUT /workflows/{id} · DELETE (archive) · deploy · execute
                · clone · export · import · steps · step-connections · webhooks
Versions        GET /workflows/{id}/versions · GET …/{n} · POST …/{n}/restore
Exécutions      GET /executions · GET /executions/{id} · POST cancel · retry · replay
                GET /workflows/{id}/executions · GET /executions/{id}/compare?with=N
                GET /executions/{id}/stream (SSE) · GET …/audit · GET …/audit.html
                POST …/audit/share · DELETE …/audit/share
Templates       GET /templates · POST /templates/{key}
Steps           GET /steps/types
Analytics       GET /analytics/summary?days=N
Approbations    GET /approvals · GET /approvals/pending · POST /approvals/{id}/respond (admin)
Assistant       GET /assistant/messages · POST /assistant/messages (6/min) · DELETE
                GET|PUT|DELETE /assistant/settings          (admin, par workspace)
Intégrations    GET /integrations · POST /integrations/{type}/connect
Clés d'API      GET|POST /keys · POST /keys/{id}/rotate · DELETE /keys/{id}
Schedules       apiResource /schedules · POST …/pause · POST …/resume
Queue           GET /queue/stats · GET /queue/failed · POST retry · DELETE
Audit           GET /audit/{execution}?expires=…&signature=…&s=…   (public, signé, révocable)
Métriques       GET /metrics                                      (Prometheus, agrégats seuls)
Webhook entrant POST /webhook/{token}                       (public, signé, throttlé)
```

**Autorisation.** `team_members.role` vaut `admin` ou `member`. Le middleware
`EnsureRole` (`role:admin`) garde les actions destructrices ou sensibles :
archivage de workflow, deploy, connexion d'intégration, rotation/désactivation de
webhook, purge/retry de la queue, **réponse à une approbation**. Un membre lit et
exécute, mais reçoit **403** sur le reste ; un utilisateur sans appartenance à
l'espace reçoit 404.

**Limites de débit.** Connexion 5/min par email + IP, inscription 10/h par IP,
API authentifiée 120/min, **et chaque clé d'API a son propre plafond** (`rate_limit`
à la création, 1–10 000/min, bucket `api-key:{id}`, défaut `WORKLESS_RATE_API`),
écritures qui créent du travail 60/min, messages assistant 6/min (un message = un
run d'agent), métriques 60/min, webhook public 60/min par token + IP (au-delà :
**429** avec `Retry-After`, `X-RateLimit-*`).

---

## 4. Types de Steps (Phase 1)

### TRIGGERS (déclencheurs)
| Type | Config |
|------|--------|
| `webhook` | Token + secret HMAC générés ; payload fusionné à la racine de l'input ; `Idempotency-Key` supporté |
| `schedule` | Ligne `schedules` (cron + timezone) évaluée chaque minute par `schedule:check` |

`manual` n'est pas un type de step : c'est `executions.triggered_by = manual`,
produit par `POST /workflows/{id}/execute`.

Un webhook est **asynchrone** : `POST /webhook/{token}` répond immédiatement
`{"status":"accepted","execution_id":N}` (ou `duplicate` + `idempotent: true`) et
l'exécution se suit via `GET /executions/{id}`. Il n'existe pas de step
« répondre au webhook » : une réponse synchrone demanderait une exécution
synchrone, ce que la queue ne fait pas.

### ACTIONS (exécutions)
| Type | Config |
|------|--------|
| `http_request` | URL, méthode, headers, body, timeout |
| `condition` | Expression JS/JSON logic (if/else) |
| `delay` | Durée (secondes/minutes/heures) |
| `loop` | Corps ré-exécuté à chaque passe : `max_iterations` (1-50), sortie optionnelle `condition_field`/`condition_operator`/`condition_value` ; `execution_step_results.pass` compte les passages |
| `transform` | Transformation JSON (jq-like) |
| `email` / `email_send` | SMTP config |
| `discord_message` | `webhook_url`, `content` (template `{{champ}}`), `username`, `avatar_url` |
| `slack_message` | `webhook_url`, `text` (template), `channel`, `blocks` |
| `telegram_message` | `bot_token` (ou `TELEGRAM_BOT_TOKEN`), `chat_id`, `text`, `parse_mode` |

Les webhooks Discord/Slack sont des URL de salon : aucune clé API, aucun OAuth. Le bot
Telegram est celui de l'utilisateur (BotFather).

**Les triggers ne s'exécutent jamais.** `webhook` et `schedule` (`DispatcherJob::TRIGGER_TYPES`)
ne sont que la porte d'entrée du graphe : le moteur les saute et démarre sur leurs cibles
`success`, sans exiger de runner pour eux. `error_handler` est sauté de la même manière en
démarrage et n'est atteint que par une branche `error`.

### Templates

`config/templates.php` décrit les workflows de départ ; `GET /api/templates` les liste sans leur
config et `POST /api/templates/{key}` les copie dans le workspace courant (steps + connexions,
rien ne reste lié au modèle). Un template n'est accepté que si : clés uniques, types de steps
connus (runner ou trigger), connexions résolues, aucun cycle, aucune étape orpheline — c'est
vérifié par `TemplateTest::test_every_template_is_a_valid_runnable_graph`.

Templating : `{{chemin.pointe}}` (résolu avec `data_get`) et `{{input}}` (payload complet en JSON)
fonctionnent dans l'URL, les en-têtes et le corps des requêtes HTTP (y compris les corps imbriqués),
`to`/`subject`/`body` des emails, `value` d'une condition, `condition_value` d'une boucle, le
prompt AI, les messages Discord/Slack/Telegram, le contenu des fichiers, les bindings SQL et les
inputs d'un sous-workflow. Le payload d'un webhook est fusionné **à la racine** de l'input :
`{{email}}`, `{{total}}` — pas `{{trigger.body.email}}`.

Retry par step (hors triggers) : `retry_on_fail` (bool), `max_tries` (1-5, défaut 3),
`wait_between_tries` (ms, 0-5000, défaut 1000), `backoff` (`fixed` ou `exponential`).
Le nombre de tentatives réellement effectuées est stocké dans `execution_step_results.attempt_number`.

Concurrence : `max_concurrent` (1-100, optionnel) sur un workflow. Quand la limite est atteinte,
le job est **remis en file** (`release(15 s)`) et l'exécution reste `pending`, au lieu de tourner en
parallèle. `null` = illimité.

Rejeu : `POST /executions/{id}/retry` crée une nouvelle exécution. Si un step a échoué, elle
reprend **à ce step** avec l'input qu'il avait (`resume_step_id`), sans rejouer l'amont ;
sinon elle repart du début. Seules les exécutions terminées sont rejouables (422 sinon).

Rétention : `workless:purge-executions` supprime les exécutions terminées plus vieilles que
`WORKLESS_RETENTION_DAYS` (défaut 30, `0` désactive), avec leurs logs et résultats de steps
(cascade). Planifié chaque nuit à 03:15 ; `--dry-run` pour compter sans supprimer.

Exécutions fantômes : rien d'autre ne repasse une exécution `running` en statut terminal, donc un
worker tué en pleine étape laissait une ligne qui se prétendait vivante — elle occupait un slot
`max_concurrent`, **empêchait de restaurer une version** (la route refuse tant qu'un
`pending`/`running` existe), faussait l'analytique et n'alertait jamais. `workless:reap` fait la
transition : `running` sans heartbeat depuis `WORKLESS_REAP_MINUTES` (défaut 30, au-dessus du budget
d'étape de 540 s), `pending` depuis `WORKLESS_REAP_PENDING_MINUTES` (défaut 60) ou `paused` sur une
approbation dont l'échéance est passée (`expires_at`, `WORKLESS_APPROVAL_TTL_HOURS`, défaut 72) →
`failed`, avec un message explicite, une ligne `warn` dans le log du run, et l'appel du webhook
d'échec. Planifié toutes les 5 minutes ; `--dry-run` liste sans écrire.

Alerte sur seuil : une exécution qui échoue seule est un bug ; la même toutes les vingt minutes est
un workflow que personne n'a réparé. Un workflow peut porter une règle de débit —
`failure_threshold_count` (≥ 2) et `failure_threshold_minutes` (1–1440, défaut 60) — évaluée **sur
le run qui franchit le seuil** (pas de balayage à ordonnancer) : le webhook déjà configuré reçoit
alors un événement `workflow.failure_threshold` avec la fenêtre, le compte et les coordonnées du
dernier run, puis se taît jusqu'à ce que la fenêtre glisse (`failure_threshold_alerted_at`, un
alerte par fenêtre). Champs `null` = règle désactivée ; l'alerte par run reste inchangée. Dans
l'interface, les deux nombres vivent dans le popover **Alertes** du builder — désactivés tant
qu'aucune URL n'est armée, et le bouton affiche le seuil (`Alertes 4/45m`) quand il est posé.

Schedule muet : `schedule:check` déclenche ce qui est dû, mais ne dit rien de ce qui aurait dû
l'être. `workless:schedule-health` (toutes les heures à :05) compte, pour chaque schedule actif,
les occurrences que le cron devait livrer depuis `last_run_at` (timezone du schedule, grâce de
2 minutes pour le tick en cours), les stocke dans `missed_since` / `missed_count`, écrit un
`warn`, et avec `--notify` envoie `schedule.missed` sur le webhook du workflow — au plus une fois
par 6 h. Quand le schedule refire, `CheckSchedules` remet ces champs à zéro. Limite assumée : si
le planificateur lui-même est mort, cette commande ne tourne pas — la détection se fait alors au
premier tick après redémarrage, et le heartbeat de `/api/metrics` couvre le cas « scheduler mort ».

Révision optimiste : `GET /workflows/{id}` renvoie `data.rev` (hash du graphe : workflow + steps +
connexions). Renvoyez-le en `rev` sur `PUT /workflows/{id}` et sur les écritures de steps ; s'il a
changé entre-temps la réponse est **409** avec le `rev` courant, et chaque écriture réussie renvoie
le `rev` suivant. Sans `rev`, le comportement reste inchangé (compatibilité).

Webhooks entrants — signature : chaque trigger possède un `secret` (retourné une seule fois à la
création ou à la régénération, chiffré au repos). S'il est défini, la livraison doit porter
`X-Workless-Signature: sha256=<hmac sha256 du corps brut>`, sinon **401**. Un trigger sans secret
reste accepté (compatibilité).

Webhooks entrants : envoyez `Idempotency-Key` (ou `X-Idempotency-Key`) pour rendre la livraison
rejouable sans risque — la même clé renvoie l'exécution créée la première fois (`status:
duplicate`, `idempotent: true`) au lieu d'en démarrer une seconde.

Déclencheurs cron : `schedule:check` tourne chaque minute via `routes/console.php`. Il faut
donc `php artisan schedule:work` en dev, ou l'entrée cron `* * * * * php artisan schedule:run`
en production — sans ça, aucune planification ne se déclenche.

### Enrichissement (Phase 2)
| Type | Config |
|------|--------|
| `code` | JS/TS sandboxé (exécution Docker) |
| `ai` | Appel LLM : `provider` (`openai`, `anthropic`, `ollama`), `model`, `prompt` (template `{{champ}}` ou `{{input}}`), `system`, `api_key`, `base_url`, `temperature`, `max_tokens`, `timeout` |
| `database_query` | `query` (SELECT/WITH uniquement), `bindings`, `connection`, `limit` (max 1000) |
| `file_upload` | `disk` (configuré dans filesystems.php), `path`, `filename`, `content`, `base64` |
| `sub_workflow` | `workflow_id` ou `workflow` (nom exact), `input` (map), `max_depth` (défaut 3) |

---

## 5. Workflow DAG — Exemple

```json
{
  "version": 1,
  "steps": [
    {
      "id": "s1",
      "type": "webhook",
      "label": "Commande reçue",
      "config": { "schema": {} }
    },
    {
      "id": "s2",
      "type": "condition",
      "label": "Montant > 100€ ?",
      "config": {
        "field": "total",
        "operator": ">",
        "value": "100"
      }
    },
    {
      "id": "s3",
      "type": "http_request",
      "label": "Notifier admin",
      "config": {
        "url": "https://slack.com/api/chat.postMessage",
        "method": "POST",
        "headers": {
          "Authorization": "Bearer {{slack_token}}"
        },
        "body": {
          "channel": "#commandes",
          "text": "Nouvelle commande de {{total}}€"
        }
      }
    },
    {
      "id": "s4",
      "type": "delay",
      "label": "Attendre 1h",
      "config": { "duration": 3600 }
    },
    {
      "id": "s5",
      "type": "email_send",
      "label": "Email confirmation",
      "config": {
        "to": "{{email}}",
        "subject": "Commande confirmée",
        "body": "Merci pour votre commande de {{total}}€"
      }
    }
  ],
  "connections": [
    { "from": "s1", "to": "s2" },
    { "from": "s2:true", "to": "s3" },
    { "from": "s3", "to": "s4" },
    { "from": "s4", "to": "s5" },
    { "from": "s2:false", "to": "s5" }
  ]
}
```

---

## 6. Workflow Engine — Exécution

```
[Webhook/Schedule/Manual]
         │
         ▼
┌─────────────────────┐
│  DispatcherJob       │  ← Crée execution + dispatch le graphe
│  - Trouve workflow   │
│  - Crée execution    │
│  - Parse le DAG      │
│  - Calcule le graphe │
│  - Dispatch Step 1   │
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│  StepRunnerJob       │  ← Un job par step, chaîné
│  - Exécute le step   │
│  - Sauve le résultat │
│  - Résout prochains  │
│  - Dispatch suivant  │
│  - Gère retry/timeout│
└─────────┬───────────┘
          │
          ▼
    [Prochain Step]
    ou [Fin execution]
```

### Gestion des erreurs
- **Retry automatique** : 3 tentatives avec backoff exponentiel (1s, 5s, 30s)
- **Timeout** : configurable par step (défaut 30s)
- **Branche d'erreur** : possibilité de connecter un step sur l'erreur d'un autre
- **Notifications** : alertes Slack/Discord sur échec

---

## 7. Phases de développement

### PHASE 1 — Core Engine — **livrée**
- [x] Scaffold Laravel + PostgreSQL + Redis
- [x] Modèles de données (migrations + Eloquent)
- [x] API REST Workflows CRUD
- [x] API REST Steps CRUD + Connexions (409 arête dupliquée, 422 cycle)
- [x] Workflow Engine (`DispatcherJob`, runners par type, reprise à l'étape échouée)
- [x] Types de steps : manual, http_request, condition, delay
- [x] Executions + logs CRUD (`GET /executions`, détail, retry, cancel)
- [x] Frontend Next.js setup (layout, auth Sanctum, 401 → login)
- [x] Dashboard liste workflows
- [x] Builder visuel (React Flow, add/connect, undo/redo, mini-map, réconciliation)
- [x] Exécution manuelle avec logs temps réel (SSE — `GET /executions/{id}/stream`)
- [x] Docker Compose dev (7 services, `migrate` one-shot, healthchecks)

### PHASE 2 — Builder Visuel & Intégrations — **livrée**
- [x] Builder visuel complet (drag, zoom, undo/redo, mini-map)
- [x] Types de steps : email (SMTP), discord, telegram, slack
- [x] Gestion des intégrations (credentials chiffrés **et réellement consommés** par les steps)
- [x] Webhooks entrants (signature HMAC + idempotency-key)
- [x] Schedules (cron, `schedule:check` chaque minute)
- [x] Templates de workflows (8 modèles, intégrité vérifiée par test)
- [x] Import/export JSON (`POST /workflows/import`, round-trip testé)
- [x] Validation du DAG (cycles, arêtes dupliquées, arête hors steps)
- [x] Transform step (jq-like)
- [x] Loop step (itère vraiment, compteur `pass` par étape)

### PHASE 3 — Écosystème — **en cours**
- [x] Multi-tenant (workspaces, teams, rôles `admin`/`member` + middleware `role`)
- [x] Rate limiting (login 5/min, register 10/h, webhook 60/min) — et **quota par clé d'API** : `rate_limit` à la création (1–10000), `429` + `Retry-After` + `X-RateLimit-*` au-delà, bucket propre à chaque clé
- [—] Webhook sortant / réponse synchrone — **retiré par conception** : le moteur est asynchrone, le contrat est `{"status":"accepted","execution_id":N}`
- [x] Code step — `node:vm` **derrière `WORKLESS_CODE_STEP_ENABLED`** (opt-in, refus explicite au run) ; dans le compose il tourne dans le service **`sandbox`** (réseau `internal`, root read-only, `cap_drop: ALL`, 128 Mo / 0,5 CPU / 128 pids) via `WORKLESS_SANDBOX_URL` ; sans ce service l'étape est **refusée**, sauf `WORKLESS_CODE_STEP_VM_FALLBACK=true` pour accepter le repli vm du worker (pas une frontière)
- [—] Librairie communautaire de workflows — **hors périmètre** : outil perso, l'export/import JSON et les 8 templates couvrent déjà le partage d'un graphe (#202, option 3)
- [x] Documentation (README, CONTRIBUTING, `docs/api.md` vérifié, `docs/architecture.md`, WORKLESS.md, AGENTS.md)
- [x] Site vitrine — la landing est la page d'accueil de l'app (`frontend/src/app/page.tsx`), elle porte la bande de run et les chiffres mesurés ; pas de site séparé
- [x] Docker Compose production (mêmes services, images buildées en CI)
- [~] Monitoring — `GET /api/metrics` (Prometheus, agrégats seuls) ; alerte d'échec par run (webhook, v0.11.0), **alerte sur seuil par workflow** (`failure_threshold_count/minutes` → `workflow.failure_threshold`, une par fenêtre), schedule muet compté (`workless:schedule-health` → `schedule.missed`), heartbeat scheduler dans les métriques (`workless_heartbeat_timestamp`) et run fantôme reapé (`workless:reap`) ; **latence exportée** en histogramme Prometheus
(`workless_execution_duration_seconds`, v0.14.0) avec l'alerte p95 dans `docs/operations.md`
- [x] Replay auditable (`POST /executions/{id}/replay` sur une copie de la définition épinglée + `GET /executions/{id}/audit`)
- [x] Comparaison de deux exécutions (`GET /executions/{id}/compare` — première divergence, étape par étape), reliée au diff des deux définitions épinglées, **avec les payloads d'entrée/sortie quand ils diffèrent**
- [x] Alerte d'échec par workflow : un webhook appelé une fois par run `failed` (run, version, étape, erreur), corps `generic` / Slack / Discord, même garde de cible qu'une étape
- [x] Diff de deux définitions épinglées (`GET /workflows/{id}/versions/{from}/diff/{to}`) — étapes ajoutées/retirées/modifiées champ par champ, connexions, résumé ; **affiché dans la page Historique** (deux versions sélectionnées)

### PHASE 4 — Version 0.4 « Ledger & audit » — **livrée**
- [x] Versions de workflow épinglées (`/workflows/{id}/versions`) et restauration qui crée une **nouvelle** version — restaurer reste réversible
- [x] Replay sur la définition épinglée, comparaison de deux exécutions, partage d'audit signé 7 jours et **révocable** (le secret du run tombe, tous les liens meurent)
- [x] Step `agent` (`cli` sur le worker ou `http` via le bridge), opt-in, prompt en un seul argv, environnement vidé
- [x] Assistant : lecture du fil, action possible uniquement sur trois intentions nommées, **6 messages/min par utilisateur**
- [x] Approbations : répondre est une action `admin` — un gate que n'importe qui relâche ne garde rien
- [x] `max_concurrent` : re-dispatch 15 s / plafond 1 h / message qui nomme la limite (plus de `release()` qui brûle le budget de retry)
- [x] Interface Ledger — une identité, rien qui flotte, tampons de statut, `.ledger` ; builder au clavier, ruban de run, états d'erreur « ce n'est pas une liste vide »
- [x] `duration_ms` élargi en `bigint` : un run mis en pause puis repris des semaines plus tard redevient fermable
- [x] Rétention honnête : `purge-executions` efface aussi les vieux messages Assistant
- [x] IMAP (réception) — `mail_list` / `mail_fetch`, bornés, et l'hôte IMAP passe par le même garde d'adresse que les autres steps

**État au 2026-12-24 (mesuré, pas estimé) :** 635 tests / 2 677 assertions
(tous passés sur PostgreSQL en CI), **79 routes `/api`**, 22 types de steps servis par
`/api/steps/types`, 8 templates, **55 migrations**, 10 commandes `workless:*` (+ `schedule:check`), **69 tests vitest**
côté frontend (19 fichiers) et **16** côté desktop (4 fichiers), dans la CI, 33 tests Playwright sur 15 specs (web) et 8 sur 3 (desktop), CI à 10 checks
(backend Postgres, frontend, e2e, images Docker, desktop Tauri, ops promtool, analyse PHP,
analyse TS, audits composer + npm, CodeQL). Les chiffres de
cette ligne sont re-mesurés à chaque release — voir [[docs/RELEASING]] pour la
procédure et les portes à franchir.

---

## 8. Structure des dossiers

```
workless/
├── backend/                    # Laravel 13
│   ├── app/
│   │   ├── Http/
│   │   │   ├── Controllers/Api/
│   │   │   │   ├── WorkflowController.php
│   │   │   │   ├── StepController.php
│   │   │   │   ├── ExecutionController.php
│   │   │   │   ├── IntegrationController.php
│   │   │   │   ├── WebhookController.php
│   │   │   │   └── TeamController.php
│   │   │   └── Resources/
│   │   ├── Models/
│   │   │   ├── Workflow.php
│   │   │   ├── WorkflowVersion.php
│   │   │   ├── Step.php
│   │   │   ├── StepConnection.php
│   │   │   ├── Execution.php
│   │   │   ├── ExecutionStepResult.php
│   │   │   ├── ExecutionLog.php
│   │   │   ├── Integration.php
│   │   │   ├── WebhookTrigger.php
│   │   │   ├── Schedule.php
│   │   │   ├── Workspace.php
│   │   │   └── Team.php
│   │   ├── Jobs/
│   │   │   ├── DispatcherJob.php
│   │   │   ├── StepRunnerJob.php
│   │   │   └── WebhookJob.php
│   │   ├── Engine/
│   │   │   ├── DAGParser.php
│   │   │   ├── StepRunner/
│   │   │   │   ├── HttpRequestRunner.php
│   │   │   │   ├── ConditionRunner.php
│   │   │   │   ├── DelayRunner.php
│   │   │   │   ├── EmailRunner.php
│   │   │   │   ├── DiscordRunner.php
│   │   │   │   ├── TelegramRunner.php
│   │   │   │   └── SlackRunner.php
│   │   │   └── ExpressionEngine.php
│   │   └── Services/
│   │       ├── WorkflowService.php
│   │       ├── ExecutionService.php
│   │       ├── IntegrationService.php
│   │       └── TemplateService.php
│   ├── config/
│   ├── database/migrations/
│   ├── routes/api.php
│   └── docker/
│
├── frontend/                   # Next.js 16
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/
│   │   │   ├── (dashboard)/
│   │   │   │   ├── workflows/
│   │   │   │   ├── executions/
│   │   │   │   ├── integrations/
│   │   │   │   └── settings/
│   │   │   └── builder/
│   │   │       └── [workflowId]/
│   │   │           └── page.tsx
│   │   ├── components/
│   │   │   ├── ui/              # shadcn/ui composants
│   │   │   ├── builder/         # React Flow nodes
│   │   │   │   ├── WorkflowCanvas.tsx
│   │   │   │   ├── nodes/
│   │   │   │   │   ├── TriggerNode.tsx
│   │   │   │   │   ├── ActionNode.tsx
│   │   │   │   │   ├── ConditionNode.tsx
│   │   │   │   │   └── DelayNode.tsx
│   │   │   │   ├── edges/
│   │   │   │   │   └── WorkflowEdge.tsx
│   │   │   │   └── panels/
│   │   │   │       ├── NodeConfigPanel.tsx
│   │   │   │       └── StepPalette.tsx
│   │   │   └── layouts/
│   │   ├── hooks/
│   │   ├── lib/
│   │   │   ├── api.ts
│   │   │   └── workflow-engine.ts
│   │   └── types/
│   └── package.json
│
├── docker/
│   ├── Dockerfile.backend
│   ├── Dockerfile.frontend
│   └── docker-compose.yml
│
├── docs/
│   ├── architecture.md
│   ├── api-reference.md
│   ├── deployment.md
│   └── contributing.md
│
└── README.md
```

---

## 9. Dépendances techniques détaillées

### Backend (Composer)
```
laravel/framework (13.8)
laravel/sanctum (tokens API)
laravel/tinker
predis/predis (Redis)
spatie/laravel-permission (rôles/permissions)
spatie/laravel-query-builder (filtrage API)
```

### Frontend (npm)
```
next@15
react@19
tailwindcss@4
@xyflow/react (React Flow)
@radix-ui/* (shadcn primitives)
shadcn/ui
zustand
@tanstack/react-query
lucide-react (icônes)
sonner (notifications)
@hookform/resolvers (formulaires)
zod (validation)
```

---

## 10. Infra Docker Compose (dev)

```yaml
services:
  postgres:
    image: postgres:16-alpine
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

  backend:
    build: ./backend
    ports: ["8000:8000"]
    depends_on: [postgres, redis]
    environment:
      - DB_HOST=postgres
      - REDIS_HOST=redis

  queue:
    build: ./backend
    command: php artisan queue:work --queue=high,default,low
    depends_on: [postgres, redis]

  frontend:
    build: ./frontend
    ports: ["3000:3000"]
    depends_on: [backend]

volumes:
  pgdata:
```

---

## 11. Roadmap

```
Semaine 1 : Core Engine (phase 1)
  ├─ J1 : Scaffold Laravel + Next.js + Docker
  ├─ J2 : Modèles + Migrations + API Workflows
  ├─ J3 : Engine (Dispatcher + StepRunner) + steps basiques
  ├─ J4 : Builder visuel React Flow
  └─ J5 : Intégration + Debug + Démo fonctionnelle

Semaine 2 : Builder & Intégrations (phase 2)
  ├─ Intégrations email, Discord, Telegram, Slack
  ├─ Webhooks, schedules
  ├─ Canvas avancé (undo, templates, validation)
  └─ Import/export JSON

Semaine 3+ : Écosystème (phase 3)
  ├─ Multi-tenant
  ├─ Code step (Docker sandbox)
  ├─ Documentation + site
  └─ Release publique
```

---

## 12. Ce dont on a besoin pour commencer

### Aujourd'hui
- [ ] `workless/backend` — Laravel 13 + PostgreSQL + Redis
- [ ] `workless/frontend` — Next.js 16 + Tailwind + shadcn/ui + React Flow
- [ ] `docker-compose.yml` pour le dev
- [ ] Modèles de données (migrations)
- [ ] API Workflows CRUD

### Ce qu'il faudra installer sur le PC
- Composer (déjà dispo via Laravel)
- Node.js 24 (déjà dispo)
- Redis (via Docker)
- React Flow dans le frontend

---

Prêt à démarrer ? Je propose de commencer par :

1. Créer l'arborescence `workless/`
2. `composer create-project laravel/laravel backend`
3. `npx create-next-app@latest frontend`
4. Config Docker + modèles de données
5. Première API opérationnelle

T'es chaud pour qu'on lance ça ? 🚀
