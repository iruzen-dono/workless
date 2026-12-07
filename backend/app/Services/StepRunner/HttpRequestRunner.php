<?php

namespace App\Services\StepRunner;

use App\Support\StepBudget;
use Illuminate\Support\Facades\Http;

class HttpRequestRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function run(array $input, array $config): array
    {
        // Same rule as the delay: a timeout above the worker's budget would be
        // killed mid-request, so it is refused with the field and the number.
        if ($over = StepBudget::violation('http_request', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $method = strtoupper((string) ($config['method'] ?? 'GET'));
        $url = $this->interpolate((string) ($config['url'] ?? ''), $input);
        $body = $config['body'] ?? null;
        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(1, (int) $config['timeout'])
            : 30;

        if ($url === '') {
            return [
                'success' => false,
                'error' => 'URL is required for HTTP request step.',
            ];
        }

        // A member writes this URL: the destination is checked before anything
        // is sent, on the resolved addresses, and redirects are not followed.
        $target = HttpTargetGuard::inspect($url);

        if ($target['rejection'] !== null) {
            return [
                'success' => false,
                'error' => $target['rejection'],
            ];
        }

        $rawHeaders = $config['headers'] ?? [];

        // The builder stores headers as a JSON string; API clients send an object.
        if (is_string($rawHeaders)) {
            $decodedHeaders = json_decode($rawHeaders, true);
            $rawHeaders = is_array($decodedHeaders) ? $decodedHeaders : [];
        }

        $headers = [];

        foreach (is_array($rawHeaders) ? $rawHeaders : [] as $name => $value) {
            if (is_string($value)) {
                $headers[$name] = $this->interpolate($value, $input);
            } elseif (is_scalar($value)) {
                $headers[$name] = (string) $value;
            }
        }

        if (is_string($body)) {
            $body = $this->interpolate($body, $input);
        } elseif (is_array($body)) {
            $body = $this->interpolateArray($body, $input);
        }

        $options = ['allow_redirects' => false];

        // Dial the address that was checked: the client must not ask the
        // resolver again, or a name that answers public then loopback walks in.
        if ($target['resolve'] !== []) {
            // Pinning is the point: without the curl handler Guzzle would send
            // the request from a second, unchecked resolution and the TOCTOU
            // window the guard exists to close would reopen.
            if (! defined('CURLOPT_RESOLVE')) {
                return [
                    'success' => false,
                    'error' => 'HTTP request refused: the curl extension is required to pin the checked address.',
                ];
            }

            $options['curl'] = [CURLOPT_RESOLVE => $target['resolve']];
        }

        try {
            $request = Http::withHeaders($headers)
                ->withOptions($options)
                ->timeout($timeout);

            if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true) && $body !== null) {
                $payload = is_string($body) ? $body : (string) json_encode($body);
                $request = $request->withBody($payload, 'application/json');
            }

            $response = $request->send($method, $url);
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'error' => 'HTTP request failed: '.$e->getMessage(),
            ];
        }

        $decoded = null;

        try {
            $candidate = json_decode($response->body(), true, 512, JSON_THROW_ON_ERROR);
            $decoded = is_array($candidate) ? $candidate : null;
        } catch (\Throwable) {
            // Not JSON: body stays available as text.
        }

        $data = array_filter([
            'status' => $response->status(),
            'body' => $response->body(),
            'json' => $decoded,
            'headers' => $response->headers(),
        ], fn ($value) => $value !== null);

        $result = [
            'success' => $response->successful(),
            'status' => $response->status(),
            'body' => $response->body(),
            'headers' => $response->headers(),
            'data' => $data,
        ];

        if (! $response->successful()) {
            $result['error'] = "HTTP {$response->status()}: ".mb_substr($response->body(), 0, 400);
        }

        return $result;
    }

    /**
     * @param  array<mixed>  $values
     * @return array<mixed>
     */
    private function interpolateArray(array $values, array $input): array
    {
        $resolved = [];

        foreach ($values as $key => $value) {
            if (is_string($value)) {
                $resolved[$key] = $this->interpolate($value, $input);
            } elseif (is_array($value)) {
                $resolved[$key] = $this->interpolateArray($value, $input);
            } else {
                $resolved[$key] = $value;
            }
        }

        return $resolved;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'method', 'label' => 'Method', 'type' => 'select', 'help' => 'GET lit, POST crée, PUT/PATCH met à jour, DELETE supprime. La requête part du serveur, pas de ton navigateur.', 'options' => [['value' => 'GET', 'label' => 'GET'], ['value' => 'POST', 'label' => 'POST'], ['value' => 'PUT', 'label' => 'PUT'], ['value' => 'DELETE', 'label' => 'DELETE']]],
            ['key' => 'url', 'label' => 'URL', 'type' => 'text', 'placeholder' => 'https://api.example.com/endpoint', 'help' => 'L\'adresse complète, appelée par le serveur Workless. Elle doit être joignable depuis le conteneur backend : les adresses privées et loopback sont refusées.'],
            ['key' => 'headers', 'label' => 'Headers (JSON)', 'type' => 'textarea', 'placeholder' => '{"Authorization": "Bearer {{token}}"}', 'help' => 'Un objet JSON, un en-tête par ligne. {{champ}} est remplacé par la valeur produite par l\'étape d\'avant.'],
            ['key' => 'body', 'label' => 'Body', 'type' => 'textarea', 'placeholder' => '{"key": "{{value}}"}', 'help' => 'Envoyé tel quel avec POST, PUT, PATCH et DELETE. {{champ}} y est interpolé aussi.'],
            ['key' => 'timeout', 'label' => 'Timeout (secondes)', 'type' => 'number', 'placeholder' => '30', 'help' => 'Passé ce délai, l\'étape échoue avec l\'erreur cURL au lieu de bloquer le run.'],
        ];
    }
}
