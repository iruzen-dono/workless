<?php

/**
 * Starter workflows. Instantiating one copies its steps and connections into
 * the caller's workspace; nothing is linked back to the template afterwards.
 */
return [
    'slack-notify' => [
        'name' => 'Webhook → Slack',
        'description' => 'Notifie un salon Slack à chaque appel du webhook.',
        'category' => 'Notifications',
        'icon' => 'Zap',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Webhook entrant',
                'config' => [], 'x' => 0, 'y' => 120,
            ],
            [
                'key' => 'notify', 'type' => 'slack_message', 'label' => 'Notifier Slack',
                'config' => [
                    'webhook_url' => '',
                    'text' => 'Nouvel événement reçu : {{input}}',
                ], 'x' => 280, 'y' => 120,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'notify'],
        ],
    ],

    'ai-triage' => [
        'name' => 'Triage IA → Discord',
        'description' => 'Classe un ticket entrant avec un LLM, puis prévient Discord.',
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
                    'provider' => 'openai',
                    'model' => 'gpt-4o-mini',
                    'prompt' => "Classe ce ticket en une phrase, puis donne sa priorité (urgent/normal) :\n{{input}}",
                    'max_tokens' => 200,
                ], 'x' => 280, 'y' => 120,
            ],
            [
                'key' => 'notify', 'type' => 'discord_message', 'label' => 'Prévenir Discord',
                'config' => [
                    'webhook_url' => '',
                    'content' => 'Ticket classé : {{response}}',
                ], 'x' => 560, 'y' => 120,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'triage'],
            ['from' => 'triage', 'to' => 'notify'],
        ],
    ],

    'daily-report' => [
        'name' => 'Rapport quotidien par email',
        'description' => 'Interroge une URL de statut chaque matin et envoie le résultat par email.',
        'category' => 'Monitoring',
        'icon' => 'Clock',
        'steps' => [
            [
                'key' => 'cron', 'type' => 'schedule', 'label' => 'Chaque matin',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'fetch', 'type' => 'http_request', 'label' => 'Lire le statut',
                'config' => [
                    'method' => 'GET',
                    'url' => 'https://status.example.com/api/summary',
                    'headers' => '{}',
                    'timeout' => 15,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'mail', 'type' => 'email', 'label' => 'Envoyer le rapport',
                'config' => [
                    'to' => '',
                    'subject' => 'Rapport quotidien',
                    'body' => "Statut du jour :\n{{body}}",
                ], 'x' => 560, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'cron', 'to' => 'fetch'],
            ['from' => 'fetch', 'to' => 'mail'],
        ],
    ],

    'http-health-check' => [
        'name' => 'Sonde HTTP → alerte',
        'description' => 'Vérifie une URL toutes les heures et alerte immédiatement si le statut est >= 400.',
        'category' => 'Monitoring',
        'icon' => 'Activity',
        'steps' => [
            [
                'key' => 'cron', 'type' => 'schedule', 'label' => 'Toutes les heures',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'check', 'type' => 'http_request', 'label' => 'Sonder l\'URL',
                'config' => [
                    'method' => 'GET',
                    'url' => 'https://example.com/health',
                    'headers' => '{}',
                    'timeout' => 10,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'gate', 'type' => 'condition', 'label' => 'Statut >= 400 ?',
                'config' => ['field' => 'status', 'operator' => 'gte', 'value' => 400],
                'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'alert', 'type' => 'slack_message', 'label' => 'Alerter Slack',
                'config' => [
                    'webhook_url' => '',
                    'text' => 'Service injoignable (statut {{status}}) : {{body}}',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'cron', 'to' => 'check'],
            ['from' => 'check', 'to' => 'gate'],
            ['from' => 'gate', 'to' => 'alert'],
        ],
    ],

    'ai-email-summary' => [
        'name' => 'Texte → image → email',
        'description' => 'Reçoit un texte par webhook, en fait décrire une illustration par un LLM, la génère, puis l\'envoie par email en pièce jointe. Deux choses à renseigner : l\'URL de votre modèle (Ollama, LM Studio, vLLM…) et l\'adresse du destinataire.',
        'category' => 'IA',
        'icon' => 'Image',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Texte entrant',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'description', 'type' => 'ai', 'label' => 'Décrire l\'illustration',
                'config' => [
                    // A local model by default: the container reaches the host
                    // through host.docker.internal. Pick `custom` for anything
                    // answering /chat/completions.
                    'provider' => 'custom',
                    'base_url' => 'http://host.docker.internal:11434/v1',
                    'model' => 'llama3.2',
                    // `{{text}}` reads the webhook body's field directly, so the
                    // prompt receives the sentence, not a JSON envelope.
                    'prompt' => "Transforme ce texte en une description visuelle pour un générateur d'images : sujet, style, lumière, cadrage, palette. Une seule phrase, en anglais, sans préambule.\n\n{{text}}",
                    'max_tokens' => 200,
                    'temperature' => 0.4,
                ], 'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'image', 'type' => 'image', 'label' => 'Générer l\'image',
                'config' => [
                    'provider' => 'a1111',
                    'base_url' => 'http://host.docker.internal:7860',
                    'prompt' => '{{response}}',
                    'negative_prompt' => 'text, watermark, signature, blurry, low quality',
                    'size' => '768x768',
                    'steps' => 28,
                    'cfg_scale' => 7,
                ], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'mail', 'type' => 'email', 'label' => 'Envoyer l\'image',
                'config' => [
                    'to' => '',
                    'subject' => 'Votre illustration',
                    'body' => "Illustration générée à partir de votre texte.\n\nDescription utilisée :\n{{prompt}}",
                    'attach' => '{{absolute_path}}',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'description'],
            ['from' => 'description', 'to' => 'image'],
            ['from' => 'image', 'to' => 'mail'],
        ],
    ],
    'sql-digest' => [
        'name' => 'Digest SQL quotidien',
        'description' => 'Lit une requête SELECT en lecture seule, la commente avec un LLM et l\'envoie par email.',
        'category' => 'Données',
        'icon' => 'Database',
        'steps' => [
            [
                'key' => 'cron', 'type' => 'schedule', 'label' => 'Chaque matin',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'query', 'type' => 'database_query', 'label' => 'Lire les chiffres',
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
                    'provider' => 'openai',
                    'model' => 'gpt-4o-mini',
                    'prompt' => "Voici les dernières exécutions de ce workspace. Dis en 3 phrases ce qui ressort :\n{{input}}",
                    'max_tokens' => 300,
                ], 'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'mail', 'type' => 'email', 'label' => 'Envoyer le digest',
                'config' => [
                    'to' => '',
                    'subject' => 'Digest quotidien',
                    'body' => '{{response}}',
                ], 'x' => 840, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'cron', 'to' => 'query'],
            ['from' => 'query', 'to' => 'comment'],
            ['from' => 'comment', 'to' => 'mail'],
        ],
    ],

    'approval-publish' => [
        'name' => 'Brouillon IA → validation → publication',
        'description' => 'Génère un texte, le fait valider par un humain, puis publie seulement après accord.',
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
                    'provider' => 'openai',
                    'model' => 'gpt-4o-mini',
                    'prompt' => "Rédige un brouillon court et factuel sur :\n{{input}}",
                    'max_tokens' => 500,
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
                'key' => 'report', 'type' => 'slack_message', 'label' => 'Notifier Slack',
                'config' => [
                    'webhook_url' => '',
                    'text' => 'Publication effectuée (statut {{status}}).',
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

    'loop-batch' => [
        'name' => 'Lot de lignes → API',
        'description' => 'Découpe une liste en lot et appelle une API pour chaque élément, puis prévient Discord.',
        'category' => 'Données',
        'icon' => 'Repeat',
        'steps' => [
            [
                'key' => 'hook', 'type' => 'webhook', 'label' => 'Liste entrante',
                'config' => [], 'x' => 0, 'y' => 160,
            ],
            [
                'key' => 'rows', 'type' => 'transform', 'label' => 'Extraire les lignes',
                'config' => ['operation' => 'json_path', 'source_field' => 'items'],
                'x' => 280, 'y' => 160,
            ],
            [
                'key' => 'each', 'type' => 'loop', 'label' => 'Pour chaque ligne',
                'config' => ['max_iterations' => 50],
                'x' => 560, 'y' => 160,
            ],
            [
                'key' => 'push', 'type' => 'http_request', 'label' => 'Envoyer la ligne',
                'config' => [
                    'method' => 'POST',
                    'url' => 'https://example.com/api/rows',
                    'headers' => '{"Content-Type": "application/json"}',
                    'body' => '{"row": "{{input}}"}',
                    'timeout' => 15,
                ], 'x' => 840, 'y' => 160,
            ],
            [
                'key' => 'done', 'type' => 'discord_message', 'label' => 'Confirmer sur Discord',
                'config' => [
                    'webhook_url' => '',
                    'content' => 'Lot traité : {{result}}',
                ], 'x' => 1120, 'y' => 160,
            ],
        ],
        'connections' => [
            ['from' => 'hook', 'to' => 'rows'],
            ['from' => 'rows', 'to' => 'each'],
            ['from' => 'each', 'to' => 'push'],
            ['from' => 'push', 'to' => 'done'],
        ],
    ],
];
