<?php

// Cross-origin policy of the API.
//
// A browser on another origin may read an /api response only when its origin is
// listed here. The SPA runs on its own origin (http://localhost:3000 with the
// compose stack), so those origins are allowed out of the box; a deployment on
// another host sets CORS_ALLOWED_ORIGINS (comma-separated).
//
// Before this file existed Laravel answered `Access-Control-Allow-Origin: *`.
// With the bearer token in a header that is not directly exploitable — a third
// party site has no token — but the wildcard would become a hole the day the
// session moves to cookies, and it had no reason to be there.
return [
    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    // The SPA (http://localhost:3000), the desktop app's webview (Tauri: 
    // http://tauri.localhost on Windows, tauri://localhost elsewhere, and the
    // vite dev server on :1420), so the app works out of the box. A deployment
    // on another host sets CORS_ALLOWED_ORIGINS.
    'allowed_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env('CORS_ALLOWED_ORIGINS', implode(',', [
            'http://localhost:3000',
            'http://127.0.0.1:3000',
            'http://localhost:1420',
            'http://tauri.localhost',
            'https://tauri.localhost',
            'tauri://localhost',
        ]))),
    ))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    'supports_credentials' => false,
];
