{{-- Workless — execution audit pack.
     A single self-contained document: no script, no external asset, printable.
     The same "Noir" palette as the app (docs/design.md): zinc ground, near-white
     ink, hairlines, status dots — so an exported run looks like the screen it
     came from. --}}
<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Workless — {{ $workflow['name'] }} #{{ $execution['id'] }}</title>
    <style>
        :root {
            --ground: #09090b;
            --surface: #111113;
            --raised: #18181b;
            --paper: #fafafa;
            --muted: #a1a1aa;
            --faint: #82828b;
            --rule: rgba(255, 255, 255, 0.08);
            --rule-strong: rgba(255, 255, 255, 0.18);
            --signal: #fafafa;
            --ok: #4ade80;
            --ochre: #fbbf24;
            --brick: #f87171;
            --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            --mono: ui-monospace, "SF Mono", "Cascadia Mono", "Geist Mono", Consolas, monospace;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            background: var(--ground);
            color: var(--paper);
            font-family: var(--sans);
            font-size: 14px;
            line-height: 1.5;
            -webkit-font-smoothing: antialiased;
        }
        .sheet { max-width: 900px; margin: 0 auto; padding: 40px 32px 64px; }
        .eyebrow {
            font-family: var(--sans);
            font-size: 11px;
            font-weight: 500;
            letter-spacing: .08em;
            text-transform: uppercase;
            color: var(--faint);
            margin: 0;
        }
        .rule { border: 0; border-top: 1px solid var(--rule); margin: 0; }
        header.top {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            gap: 24px;
            padding-bottom: 20px;
            border-bottom: 1px solid var(--rule);
        }
        .mark { font-family: var(--sans); font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
        h1 {
            font-family: var(--sans);
            font-weight: 600;
            font-size: 28px;
            line-height: 1.15;
            letter-spacing: -.02em;
            margin: 6px 0 0;
        }
        h1 .id { font-family: var(--mono); font-size: 15px; color: var(--faint); margin-left: 8px; }
        .facts {
            display: flex;
            flex-wrap: wrap;
            gap: 8px 28px;
            margin-top: 12px;
        }
        .fact .k { font-family: var(--sans); font-size: 11px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); }
        .fact .v { font-family: var(--mono); font-size: 12px; color: var(--paper); }
        .stamp { display: inline-flex; align-items: center; gap: 7px; font-family: var(--sans); font-size: 12px; font-weight: 500; }
        .stamp::before { content: ""; width: 6px; height: 6px; border-radius: 9999px; background: currentColor; display: inline-block; }
        .s-completed { color: var(--ok); }
        .s-failed { color: var(--brick); }
        .s-running, .s-paused, .s-completed_with_errors { color: var(--ochre); }
        .s-pending, .s-cancelled, .s-skipped { color: var(--faint); }

        .ribbon { display: flex; gap: 3px; margin: 24px 0 6px; }
        .ribbon span { flex: 1; height: 26px; display: block; }
        .ribbon .n { font-family: var(--mono); font-size: 9px; color: var(--faint); text-align: center; display: block; margin-top: 4px; }
        .b-completed { background: var(--ok); }
        .b-failed { background: var(--brick); outline: 1px solid var(--brick); outline-offset: 2px; }
        .b-running { background: var(--ochre); }
        .b-skipped { background: var(--rule-strong); }
        .b-pending { background: var(--raised); }

        h2 {
            font-family: var(--sans);
            font-weight: 600;
            font-size: 18px;
            letter-spacing: -.02em;
            margin: 32px 0 10px;
        }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th {
            font-family: var(--sans);
            font-size: 12px;
            font-weight: 500;
            letter-spacing: .06em;
            text-transform: uppercase;
            color: var(--faint);
            text-align: left;
            padding: 6px 8px;
            border-bottom: 1px solid var(--rule);
        }
        td { padding: 8px; border-bottom: 1px solid var(--rule); vertical-align: top; }
        td.num, td.mono, th.num { font-family: var(--mono); font-size: 11px; color: var(--muted); }
        td.num { color: var(--faint); }
        .error { color: var(--brick); }
        .logs { font-family: var(--mono); font-size: 11px; line-height: 1.7; }
        .logs .lvl { display: inline-block; width: 52px; color: var(--faint); }
        .logs .lvl-error { color: var(--brick); }
        .logs .lvl-warn { color: var(--ochre); }
        details { margin-top: 32px; border-top: 1px solid var(--rule); padding-top: 12px; }
        summary { font-family: var(--mono); font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); cursor: pointer; }
        pre {
            font-family: var(--mono);
            font-size: 11px;
            line-height: 1.6;
            color: var(--faint);
            background: var(--surface);
            border: 1px solid var(--rule);
            padding: 12px;
            overflow: auto;
            max-height: 420px;
            white-space: pre-wrap;
            word-break: break-word;
        }
        footer {
            margin-top: 40px;
            padding-top: 12px;
            border-top: 1px solid var(--rule);
            font-family: var(--mono);
            font-size: 10px;
            letter-spacing: .1em;
            color: var(--faint);
            display: flex;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
        }
        @media print {
            :root { --ground: #fff; --surface: #f6f6f4; --raised: #e8e8e6; --paper: #111; --muted: #555; --faint: #666; --rule: rgba(0,0,0,.12); --rule-strong: rgba(0,0,0,.25); }
            .sheet { padding: 0; max-width: none; }
            .ribbon .b-pending { background: #ddd; }
            .b-skipped { background: #ccc; }
            details { display: none; }
        }
    </style>
</head>
<body>
    @php
        // The words the app uses (STATUS_LABELS, web #221 / desktop #223): the pack
        // is a French document, the API enum is not.
        $statusLabels = [
            'pending' => 'en attente',
            'running' => 'en cours',
            'paused' => 'en pause',
            'completed' => 'terminé',
            'completed_with_errors' => 'terminé avec erreurs',
            'failed' => 'échec',
            'cancelled' => 'annulé',
            'skipped' => 'ignoré',
        ];
        $label = fn (string $status): string => $statusLabels[$status] ?? str_replace('_', ' ', $status);
    @endphp

<div class="sheet">
    <header class="top">
        <div>
            <p class="eyebrow">pack d'audit</p>
            <h1>{{ $workflow['name'] }}<span class="id">#{{ $execution['id'] }}</span></h1>
        </div>
        <div class="mark">Workless</div>
    </header>

    <div class="facts">
        <div class="fact">
            <div class="k">statut</div>
            <div class="v"><span class="stamp s-{{ $execution['status'] }}">{{ $label($execution['status']) }}</span></div>
        </div>
        <div class="fact">
            <div class="k">durée</div>
            <div class="v">{{ $duration }}</div>
        </div>
        <div class="fact">
            <div class="k">déclencheur</div>
            <div class="v">{{ $execution['triggered_by'] }}</div>
        </div>
        <div class="fact">
            <div class="k">version épinglée</div>
            <div class="v">{{ $version ? 'v'.$version['version_number'].' (#' . $version['id'] . ')' : '—' }}</div>
        </div>
        <div class="fact">
            <div class="k">commencé</div>
            <div class="v">{{ $started }}</div>
        </div>
    </div>

    @if (count($steps))
        <div class="ribbon" role="img" aria-label="Déroulé des {{ count($steps) }} étapes">
            @foreach ($steps as $step)
                <div>
                    <span class="b-{{ $step['status'] }}" title="{{ $step['label'] }} — {{ $label($step['status']) }}"></span>
                    <span class="n">{{ str_pad((string) $loop->iteration, 2, '0', STR_PAD_LEFT) }}</span>
                </div>
            @endforeach
        </div>
    @endif

    @if ($execution['error_message'])
        <p class="error">{{ $execution['error_message'] }}</p>
    @endif

    <h2>Étapes ({{ count($steps) }})</h2>
    <table>
        <thead>
        <tr>
            <th class="num">#</th>
            <th>étape</th>
            <th>type</th>
            <th>statut</th>
            <th class="num">essais</th>
            <th class="num">durée</th>
        </tr>
        </thead>
        <tbody>
        @foreach ($steps as $step)
            <tr>
                <td class="num">{{ str_pad((string) $loop->iteration, 2, '0', STR_PAD_LEFT) }}</td>
                <td>
                    {{ $step['label'] }}
                    @if ($step['error'])
                        <div class="error">{{ $step['error'] }}</div>
                    @endif
                </td>
                <td class="mono">{{ $step['type'] ?? '—' }}</td>
                <td class="mono s-{{ $step['status'] }}">{{ $label($step['status']) }}</td>
                <td class="num">{{ $step['attempts'] }}</td>
                <td class="num">{{ $step['duration'] }}</td>
            </tr>
        @endforeach
        @if (! count($steps))
            <tr><td colspan="6" class="mono">Aucune étape enregistrée.</td></tr>
        @endif
        </tbody>
    </table>

    @if (count($logs))
        <h2>Journal ({{ count($logs) }} dernières lignes)</h2>
        <div class="logs">
            @foreach ($logs as $log)
                <div><span class="lvl lvl-{{ $log['level'] }}">{{ $log['level'] }}</span>{{ $log['message'] }}</div>
            @endforeach
        </div>
    @endif

    @if ($version && $version['definition'])
        <details>
            <summary>Définition épinglée (v{{ $version['version_number'] }})</summary>
            <pre>{{ json_encode($version['definition'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) }}</pre>
        </details>
    @endif

    <footer>
        <span>{{ $workspace['name'] }} · exécution #{{ $execution['id'] }} · {{ $workflow['name'] }}</span>
        <span>{{ $schema }} · généré le {{ $generated_at }}</span>
    </footer>
</div>
</body>
</html>
