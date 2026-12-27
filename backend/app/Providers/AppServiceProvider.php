<?php

namespace App\Providers;

use App\Models\ApiKey;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Login is the one endpoint an anonymous attacker can hammer; key it on
        // the email + IP so one account cannot be brute-forced from many IPs.
        RateLimiter::for('login', fn (Request $request) => Limit::perMinute(5)
            ->by(mb_strtolower((string) $request->input('email')).'|'.$request->ip()));

        RateLimiter::for('register', fn (Request $request) => Limit::perHour(10)
            ->by($request->ip()));

        // Incoming webhooks are public: cap them per token and per IP so a leak
        // of one token cannot flood the queue.
        RateLimiter::for('webhook', fn (Request $request) => Limit::perMinute(60)
            ->by((string) $request->route('token').'|'.$request->ip()));

        // Every authenticated route is throttled per caller. An API key has no
        // user, so it needs its own bucket — otherwise every client behind one
        // NAT shares a quota and two keys on one host steal each other's.
        //
        // The bucket comes from the presented credential, not from
        // `attributes('api_key')`: ThrottleRequests sits in the framework's
        // middleware priority list and therefore runs *before* the key
        // middleware, where that attribute is still null.
        RateLimiter::for('api', function (Request $request) {
            $token = (string) $request->bearerToken();

            // An API key carries its own ceiling: `AuthenticateApiKey` charges
            // `api-key:{id}` with the key's `rate_limit`, so it must not also be
            // charged here — two buckets would mean two different answers to
            // "how many requests may this key make".
            if ($token !== '' && str_starts_with($token, ApiKey::TOKEN_PREFIX)) {
                return Limit::none();
            }

            $caller = match (true) {
                // A Sanctum token resolves a user here; an API key does not, so
                // any other presented credential gets its own bucket, keyed on
                // the token itself rather than on the address behind it.
                $request->user() !== null => 'user:'.$request->user()->id,
                $token !== '' => 'key:'.hash('sha256', $token),
                default => 'ip:'.$request->ip(),
            };

            return Limit::perMinute((int) config('workless.rate_limits.api', 120))->by($caller);
        });

        // The endpoints that enqueue work are capped tighter than reads: a
        // client that loops `execute` would otherwise grow the queue unbounded.
        RateLimiter::for('api-write', fn (Request $request) => Limit::perMinute((int) config('workless.rate_limits.api_write', 60))
            ->by((string) ($request->user()?->id ?? $request->ip())));

        // One assistant message runs an agent — 25 s to two minutes of a PHP
        // worker, not an INSERT. Sharing the `api-write` bucket (60/min) let a
        // single member queue sixty agents in a minute; this bucket is what the
        // operation actually costs (#124).
        RateLimiter::for('assistant', fn (Request $request) => Limit::perMinute((int) config('workless.assistant.rate_limit', 6))
            ->by((string) ($request->user()?->id ?? $request->ip())));

        // The scrape target has no token, so the limiter is the only thing
        // between it and a loop that costs the database several aggregates a
        // call. Keyed on the IP: there is no user to key on.
        RateLimiter::for('metrics', fn (Request $request) => Limit::perMinute((int) config('workless.metrics.rate_limit', 60))
            ->by((string) $request->ip()));

        // Le lien de réinitialisation : le web client a la page /reset-password
        // (token + email dans la query string), pas l'API. Le mail est en
        // français comme le reste du produit.
        ResetPassword::createUrlUsing(fn (User $user, string $token): string => $this->resetUrl($user, $token));

        ResetPassword::toMailUsing(fn (User $user, string $token) => (new MailMessage)
            ->subject('Workless — réinitialiser votre mot de passe')
            ->line('Vous avez demandé à réinitialiser votre mot de passe Workless.')
            ->action('Choisir un nouveau mot de passe', $this->resetUrl($user, $token))
            ->line("Ce lien expire dans 60 minutes. Si vous n'êtes pas à l'origine de la demande, ignorez ce message."));
    }

    private function resetUrl(User $user, string $token): string
    {
        $base = rtrim((string) config('workless.frontend_url', 'http://localhost:3000'), '/');

        return $base.'/reset-password?token='.$token.'&email='.urlencode($user->getEmailForPasswordReset());
    }
}
