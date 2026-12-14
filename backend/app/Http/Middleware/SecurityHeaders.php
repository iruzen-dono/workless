<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The headers every browser-facing response should have carried from the start.
 *
 * Nothing here fixes an exploit on its own; together they close the cheap ones:
 * a JSON error rendered as HTML because a browser guessed the type, the app
 * framed inside someone else's page, a referrer leaking the share token of an
 * audit link to whatever the document links to.
 *
 * The audit document is server-rendered HTML with inline styles, so it gets a
 * CSP as well — `default-src 'none'` plus the one thing it needs. The JSON API
 * has no CSP: a policy on `application/json` changes nothing a browser enforces,
 * and pretending otherwise hides that the real one belongs to the Next.js app.
 */
class SecurityHeaders
{
    /**
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $headers = $response->headers;

        $headers->set('X-Content-Type-Options', 'nosniff');
        $headers->set('X-Frame-Options', 'DENY');
        $headers->set('Referrer-Policy', 'no-referrer');
        $headers->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

        $type = (string) $headers->get('Content-Type', '');

        if (str_contains($type, 'text/html')) {
            $headers->set(
                'Content-Security-Policy',
                "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            );
        }

        return $response;
    }
}
