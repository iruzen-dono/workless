<?php

/**
 * Starter workflows. Instantiating one copies its steps and connections into
 * the caller's workspace; nothing is linked back to the template afterwards.
 *
 * These are the workflows we actually run: our SaaS are watched, a quote that
 * gets no answer is chased, an episode that finishes downloads is announced,
 * a human still validates what goes out. Each description says what has to be
 * filled in before the first run.
 */
return [
    'saas-health-telegram' => [
        'name' => 'Mes SaaS : sonde de santé → Telegram',
        'description' => 'À chaque passage, interroge /up de ton service et prévient sur Telegram dès qu\'il ne répond pas en 2xx (erreur HTTP, timeout, DNS). Remplace l\'URL par la tienne, connecte Telegram dans Intégrations (ou renseigne le bot et le chat dans l\'étape), puis ajoute un schedule « */15 * * * * » sur la page Schedules.',
        'category' => 'Monitoring',
        'icon' => 'Activity',
        'steps' => [
            [
                'key' => 'cron', 'type' => 'schedule', 'label' => 'Toutes les 15 minutes',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'check', 'type' => 'http_request', 'label' => 'Sonder le service',
                'config' => [
                    'method' => 'GET',
                    'url' => 'https://quotask.example.com/up',
                    'headers' => '{}',
                    'timeout' => 10,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'alert', 'type' => 'telegram_message', 'label' => 'Alerter Telegram',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '🔴 Service injoignable : {{_error.message}}',
                ], 'x' => 560, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'cron', 'to' => 'check'],
            // The error branch is what fires on a non-2xx or a connection
            // failure: http_request reports both as a failed step.
            ['from' => 'check', 'to' => 'alert', 'type' => 'error'],
        ],
    ],

    'deploy-smoke-test' => [
        'name' => 'Push sur main → vérifier que le site répond',
        'description' => 'A reçoit le webhook d\'un déploiement (GitHub → Settings → Webhooks, ou ton script de mise en ligne), laisse 60 s au déploiement, appelle /up, et prévient sur Telegram si l\'URL ne répond pas en 2xx. Colle l\'URL du webhook (page du workflow → Webhooks) dans GitHub.',
        'category' => 'Déploiement',
        'icon' => 'Rocket',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Push / déploiement',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'wait', 'type' => 'delay', 'label' => 'Laisser le déploiement finir',
                'config' => ['delay_seconds' => 60], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'check', 'type' => 'http_request', 'label' => 'Vérifier /up',
                'config' => [
                    'method' => 'GET',
                    'url' => 'https://quotask.example.com/up',
                    'headers' => '{}',
                    'timeout' => 10,
                ], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'alert', 'type' => 'telegram_message', 'label' => 'Prévenir Telegram',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '🔴 Le site ne répond pas 60 s après le push : {{_error.message}}',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'wait'],
            ['from' => 'wait', 'to' => 'check'],
            ['from' => 'check', 'to' => 'alert', 'type' => 'error'],
        ],
    ],

    'quote-followup' => [
        'name' => 'Devis sans réponse → relance à J+3',
        'description' => 'Un devis part de Quotask (POST vers le webhook avec {reference, client, status}) : trois jours plus tard, si le statut n\'est pas « accepted », un rappel arrive sur Telegram. Change le délai dans l\'étape 2 et l\'URL du webhook côté Quotask.',
        'category' => 'Ventes',
        'icon' => 'Send',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Devis envoyé',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'wait', 'type' => 'delay', 'label' => 'Attendre 3 jours',
                'config' => ['delay_seconds' => 259200], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'gate', 'type' => 'condition', 'label' => 'Toujours pas accepté ?',
                'config' => ['field' => 'status', 'operator' => '!=', 'value' => 'accepted'], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'ping', 'type' => 'telegram_message', 'label' => 'Relancer sur Telegram',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '⏰ Devis {{reference}} ({{client}}) : toujours sans réponse après 3 jours.',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'wait'],
            ['from' => 'wait', 'to' => 'gate'],
            ['from' => 'gate', 'to' => 'ping'],
        ],
    ],

    'sonarr-episode' => [
        'name' => 'Sonarr / Radarr : épisode prêt → Telegram',
        'description' => 'Reçoit le webhook de Sonarr ou de Radarr (Settings → Connect → Webhook) et annonce sur Telegram quand un téléchargement se termine. Le webhook s\'ajoute dans les réglages de l\'application : copie l\'URL depuis la page du workflow → Webhooks.',
        'category' => 'Média',
        'icon' => 'Tv',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Webhook Sonarr / Radarr',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'gate', 'type' => 'condition', 'label' => 'Téléchargement terminé ?',
                'config' => ['field' => 'eventType', 'operator' => '==', 'value' => 'Download'], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'ping', 'type' => 'telegram_message', 'label' => 'Annoncer sur Telegram',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '📺 {{series.title}} — S{{episodes.0.seasonNumber}}E{{episodes.0.episodeNumber}} : {{episodes.0.title}} est prêt.',
                ], 'x' => 560, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'gate'],
            ['from' => 'gate', 'to' => 'ping'],
        ],
    ],

    'ai-triage' => [
        'name' => 'Ticket entrant → triage IA → Discord',
        'description' => 'Un ticket arrive par webhook ; un modèle local (Ollama sur l\'hôte par défaut, ou un autre provider en changeant l\'URL) le classe en une phrase avec sa priorité ; Discord reçoit la fiche. L\'URL du modèle est à ajuster dans l\'étape « Classer le ticket ».',
        'category' => 'IA',
        'icon' => 'Workflow',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Ticket entrant',
                'config' => [], 'x' => 0, 'y' => 120,
            ],
            [
                'key' => 'triage', 'type' => 'ai', 'label' => 'Classer le ticket',
                'config' => [
                    'provider' => 'custom',
                    'base_url' => 'http://host.docker.internal:11434/v1',
                    'model' => 'llama3.2',
                    'prompt' => "Classe ce ticket en une phrase, puis donne sa priorité (urgent/normal) :\n{{input}}",
                    'max_tokens' => 200,
                    'temperature' => 0.2,
                    'timeout' => 300,
                ], 'x' => 280, 'y' => 120,
            ],
            [
                'key' => 'notify', 'type' => 'discord_message', 'label' => 'Prévenir Discord',
                'config' => [
                    'webhook_url' => '',
                    'content' => '🎫 Ticket classé : {{response}}',
                ], 'x' => 560, 'y' => 120,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'triage'],
            ['from' => 'triage', 'to' => 'notify'],
        ],
    ],

    'approval-publish' => [
        'name' => 'Brouillon → validation humaine → publication',
        'description' => 'Un sujet arrive par webhook, un modèle rédige, l\'humain valide sur la page Approbations, puis la publication part — rien ne part sans l\'accord. Renseigne l\'URL du modèle (étape 2) et l\'URL de publication (étape 4).',
        'category' => 'Contenu',
        'icon' => 'ShieldCheck',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Sujet entrant',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'draft', 'type' => 'ai', 'label' => 'Rédiger le brouillon',
                'config' => [
                    'provider' => 'custom',
                    'base_url' => 'http://host.docker.internal:11434/v1',
                    'model' => 'llama3.2',
                    'prompt' => "Rédige un brouillon court et factuel sur :\n{{input}}",
                    'max_tokens' => 500,
                    'timeout' => 300,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'review', 'type' => 'approval', 'label' => 'Validation humaine',
                'config' => [
                    'message' => 'Publier ce brouillon ?',
                    'approval_options' => ['approve', 'reject'],
                ], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'publish', 'type' => 'http_request', 'label' => 'Publier',
                'config' => [
                    'method' => 'POST',
                    'url' => 'https://example.com/api/posts',
                    'headers' => '{"Content-Type": "application/json"}',
                    'body' => '{"body": "{{response}}"}',
                    'timeout' => 20,
                ], 'x' => 840, 'y' => 160,
            ],
            [
                'key' => 'report', 'type' => 'telegram_message', 'label' => 'Confirmer sur Telegram',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '✅ Publication effectuée (statut {{status}}).',
                ], 'x' => 1120, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'draft'],
            ['from' => 'draft', 'to' => 'review'],
            ['from' => 'review', 'to' => 'publish'],
            ['from' => 'publish', 'to' => 'report'],
        ],
    ],

    'runs-digest' => [
        'name' => 'Bilan des exécutions Workless → Telegram',
        'description' => 'Chaque matin, lit les dernières exécutions de ce workspace (dataset « executions », limité à ce workspace), les fait commenter par un modèle local et envoie le digest sur Telegram. Renseigne l\'URL du modèle (étape 3).',
        'category' => 'Données',
        'icon' => 'Database',
        'steps' => [
            [
                'key' => 'cron', 'type' => 'schedule', 'label' => 'Chaque matin',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'query', 'type' => 'database_query', 'label' => 'Lire les exécutions',
                'config' => [
                    // A dataset, not SQL: the runner injects this workspace, so the
                    // template cannot be edited into another tenant's rows.
                    'dataset' => 'executions',
                    'limit' => 30,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'comment', 'type' => 'ai', 'label' => 'Commenter la tendance',
                'config' => [
                    'provider' => 'custom',
                    'base_url' => 'http://host.docker.internal:11434/v1',
                    'model' => 'llama3.2',
                    'prompt' => "Voici les dernières exécutions de ce workspace. Dis en 3 phrases ce qui ressort (taux d'échec, lenteur, activité) :\n{{input}}",
                    'max_tokens' => 300,
                    'timeout' => 300,
                ], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'mail', 'type' => 'telegram_message', 'label' => 'Envoyer le digest',
                'config' => [
                    'bot_token' => '',
                    'chat_id' => '',
                    'text' => '📊 {{response}}',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'cron', 'to' => 'query'],
            ['from' => 'query', 'to' => 'comment'],
            ['from' => 'comment', 'to' => 'mail'],
        ],
    ],

    'github-release-discord' => [
        'name' => 'Nouvelle release GitHub → Discord',
        'description' => 'Ajoute un webhook sur ton dépôt GitHub (Settings → Webhooks → push events + Releases) et pointe-le vers l\'URL du webhook du workflow : chaque release publiée est annoncée sur Discord. Le nom du dépôt et le lien viennent du payload GitHub (release.name, release.html_url).',
        'category' => 'Veille',
        'icon' => 'Bell',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Webhook GitHub',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'gate', 'type' => 'condition', 'label' => 'Release publiée ?',
                'config' => ['field' => 'action', 'operator' => '==', 'value' => 'published'], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'ping', 'type' => 'discord_message', 'label' => 'Annoncer sur Discord',
                'config' => [
                    'webhook_url' => '',
                    'content' => '🚀 {{release.name}} est sorti : {{release.html_url}}',
                ], 'x' => 560, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'gate'],
            ['from' => 'gate', 'to' => 'ping'],
        ],
    ],
];
