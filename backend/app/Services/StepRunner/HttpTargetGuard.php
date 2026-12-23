<?php

namespace App\Services\StepRunner;

use App\Support\TargetAddress;

/**
 * Decides whether an `http_request` step may talk to a URL — and pins the
 * address it was allowed to reach.
 *
 * A workflow author is a member, not an operator: without a target check,
 * `http_request` is a request-forgery primitive that also reaches the instance
 * metadata endpoint and the private network. The judgement itself lives in
 * `TargetAddress`, shared with the steps that open their own socket; what is
 * specific here is the URL parsing and the pinning: the connection dials the
 * addresses that were checked, so a resolver that answers twice cannot walk
 * through the gap.
 *
 * A self-hosted instance that needs to call its own LAN sets
 * `WORKLESS_HTTP_ALLOW_PRIVATE=true`; see the README's "Known limitations".
 */
final class HttpTargetGuard
{
    /**
     * Null when the URL may be called, or the reason it may not.
     */
    public static function rejection(string $url): ?string
    {
        return self::inspect($url)['rejection'];
    }

    /**
     * Judges a bare host, for the steps that open their own connection and
     * cannot pin anything: `mail_list`, `mail_fetch`, the HTTP clients of
     * `image` and `whatsapp_message`.
     *
     * The operator's opt-in covers them too: an instance allowed to reach its
     * LAN is allowed to reach it over any protocol, and asking for a second
     * flag for the same intention only teaches people to set both.
     */
    public static function hostRejection(string $host): ?string
    {
        if ((bool) config('workless.http.allow_private', false)) {
            return null;
        }

        return TargetAddress::refusal($host);
    }

    /**
     * The same judgement with the sentence that names the way out: the steps
     * that dial a member-supplied host append it instead of leaving the operator
     * with a refusal they cannot act on.
     */
    public static function hostRefusal(string $host, string $field = 'host'): ?string
    {
        $reason = self::hostRejection($host);

        if ($reason === null) {
            return null;
        }

        return rtrim($reason, '. ').'. Change the '.$field
            .', or set WORKLESS_HTTP_ALLOW_PRIVATE=true on an instance meant to reach its own network.';
    }

    /**
     * @return array{rejection: ?string, resolve: list<string>}
     *                                                          `resolve` carries the `CURLOPT_RESOLVE` entries for that URL: the
     *                                                          addresses that were checked, so the client dials them instead of asking
     *                                                          the resolver a second time. Empty for an IP literal, for a name that
     *                                                          does not resolve, or when the check is disabled.
     */
    public static function inspect(string $url): array
    {
        if ((bool) config('workless.http.allow_private', false)) {
            return ['rejection' => null, 'resolve' => []];
        }

        $parts = parse_url($url);

        if ($parts === false || empty($parts['scheme'])) {
            return self::refuse('The request URL is not a valid absolute URL.');
        }

        if (! in_array(strtolower($parts['scheme']), ['http', 'https'], true)) {
            return self::refuse('Only http:// and https:// URLs are allowed for an HTTP request.');
        }

        if (empty($parts['host'])) {
            return self::refuse('The request URL is not a valid absolute URL.');
        }

        $host = trim($parts['host'], '[]');

        // An IP literal is judged directly: nothing to resolve, nothing to pin.
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return TargetAddress::isPrivate($host)
                ? self::refuse(self::privateRefusal($host))
                : ['rejection' => null, 'resolve' => []];
        }

        if (! TargetAddress::isDnsName($host)) {
            return self::refuse("The URL host '{$host}' is not a plain DNS name; use a hostname or an IP literal.");
        }

        $addresses = TargetAddress::addresses($host);

        // Fail closed: an empty answer used to mean "allowed", which let any
        // disagreement between this resolver and curl's pass through.
        if ($addresses === []) {
            return self::refuse("The URL host '{$host}' does not resolve; an HTTP request step refuses to call it.");
        }

        foreach ($addresses as $address) {
            if (! filter_var($address, FILTER_VALIDATE_IP) || TargetAddress::isPrivate($address)) {
                return self::refuse(self::privateRefusal($address));
            }
        }

        $port = isset($parts['port'])
            ? (int) $parts['port']
            : (strtolower($parts['scheme']) === 'https' ? 443 : 80);

        $resolve = [];

        foreach ($addresses as $address) {
            $resolve[] = $host.':'.$port.':'.(str_contains($address, ':') ? '['.$address.']' : $address);
        }

        return ['rejection' => null, 'resolve' => $resolve];
    }

    /**
     * The private-address refusal with its way out.
     *
     * `inspect()` is what `http_request` consults; a refusal that named no switch
     * left the operator with nothing to act on, unlike the steps that go through
     * hostRefusal() (ai, agent, email) which append the same sentence.
     */
    private static function privateRefusal(string $address): string
    {
        return rtrim(TargetAddress::privateMessage($address), '. ').'.'
            .' Change the url, or set WORKLESS_HTTP_ALLOW_PRIVATE=true on an instance meant to reach its own network.';
    }

    /**
     * @return array{rejection: string, resolve: list<string>}
     */
    private static function refuse(string $reason): array
    {
        return ['rejection' => $reason, 'resolve' => []];
    }
}
