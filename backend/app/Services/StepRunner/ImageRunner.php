<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Text to image.
 *
 * Three providers, all reachable from a container:
 * - `a1111`  talks to Stable Diffusion WebUI (`POST /sdapi/v1/txt2img`), no key;
 * - `openai` calls `POST /v1/images/generations`;
 * - `custom` makes the same call on a base URL you own (LocalAI, a proxy, a
 *   server exposing the OpenAI images route).
 *
 * The bytes are written to a disk that already exists in config/filesystems.php
 * — the step never invents an adapter or a path outside it — and the result
 * carries both the path relative to the disk and the absolute one, so the next
 * step can either attach the file or link to it.
 */
class ImageRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    private const PROVIDERS = [
        'a1111' => [
            'endpoint' => 'http://127.0.0.1:7860',
            'model' => 'stable-diffusion',
            'env_key' => null,
        ],
        'openai' => [
            'endpoint' => 'https://api.openai.com/v1',
            'model' => 'gpt-image-1',
            'env_key' => 'OPENAI_API_KEY',
        ],
        'custom' => [
            'endpoint' => '',
            'model' => '',
            'env_key' => null,
        ],
    ];

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('image', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $provider = strtolower(trim((string) ($config['provider'] ?? 'a1111')));

        if (! isset(self::PROVIDERS[$provider])) {
            return [
                'success' => false,
                'error' => "Unsupported image provider '{$provider}'. Supported providers: "
                    .implode(', ', array_keys(self::PROVIDERS)).'.',
            ];
        }

        $settings = self::PROVIDERS[$provider];
        $prompt = trim($this->interpolate((string) ($config['prompt'] ?? ''), $input));

        if ($prompt === '') {
            return ['success' => false, 'error' => 'A prompt is required for the image step.'];
        }

        $baseUrl = rtrim(trim((string) ($config['base_url'] ?? '')) ?: $settings['endpoint'], '/');

        if ($baseUrl === '') {
            return [
                'success' => false,
                'error' => "provider='{$provider}' needs a base_url (for example http://127.0.0.1:7860).",
            ];
        }

        // `base_url` is the author's, and the `a1111` preset points at loopback:
        // the same address rule as `http_request` applies before one byte is sent.
        if ($reason = HttpTargetGuard::rejection($baseUrl)) {
            return [
                'success' => false,
                'error' => $reason.' Point base_url at a public endpoint, or set '
                    .'WORKLESS_HTTP_ALLOW_PRIVATE=true on an instance meant to reach its own network.',
            ];
        }

        $model = trim((string) ($config['model'] ?? '')) ?: $settings['model'];

        $apiKey = trim((string) ($config['api_key'] ?? ''));
        if ($apiKey === '' && $settings['env_key'] !== null) {
            $apiKey = trim((string) config('services.'.$provider.'.key', env($settings['env_key'], '')));
        }

        if ($provider !== 'a1111' && $settings['env_key'] !== null && $apiKey === '') {
            return [
                'success' => false,
                'error' => "Missing API key for '{$provider}'. Set it on the step or define {$settings['env_key']} in the backend environment.",
            ];
        }

        $size = trim((string) ($config['size'] ?? '512x512'));
        if (! preg_match('/^(\d{2,4})x(\d{2,4})$/', $size, $dimensions)) {
            return ['success' => false, 'error' => "Invalid size '{$size}': expected WIDTHxHEIGHT, for example 512x512."];
        }
        $width = (int) $dimensions[1];
        $height = (int) $dimensions[2];

        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(5, (int) $config['timeout'])
            : 120;

        try {
            $negative = $this->interpolate((string) ($config['negative_prompt'] ?? ''), $input);

            $encoded = $provider === 'a1111'
                ? $this->callA1111($baseUrl, $prompt, $negative, $config, $width, $height, $timeout)
                : $this->callOpenAiCompatible($provider, $baseUrl, $apiKey, $model, $prompt, $size, $timeout);
        } catch (ConnectionException $e) {
            $reason = ConnectionFailure::summary($e);

            Log::warning('ImageRunner: connection failed', [
                'provider' => $provider,
                'base_url' => $baseUrl,
                'error' => $reason,
            ]);

            return [
                'success' => false,
                'error' => "Could not reach {$provider} at {$baseUrl}: {$reason}",
            ];
        }

        if (isset($encoded['error'])) {
            return ['success' => false, 'error' => $encoded['error']];
        }

        $bytes = base64_decode($encoded['base64'], true);

        if ($bytes === false || $bytes === '') {
            return ['success' => false, 'error' => "{$provider} returned an empty image."];
        }

        $disk = trim((string) ($config['disk'] ?? 'local'));

        if (! array_key_exists($disk, config('filesystems.disks', []))) {
            return ['success' => false, 'error' => "Unknown filesystem disk '{$disk}'."];
        }

        $path = 'workless/images/'.now()->format('Ymd-His').'-'.bin2hex(random_bytes(4)).'.png';

        if (! Storage::disk($disk)->put($path, $bytes)) {
            return ['success' => false, 'error' => "Could not write the image to disk '{$disk}'."];
        }

        $absolute = Storage::disk($disk)->path($path);

        Log::info('ImageRunner: image written', [
            'provider' => $provider,
            'disk' => $disk,
            'path' => $path,
            'bytes' => strlen($bytes),
        ]);

        return [
            'success' => true,
            'data' => [
                'provider' => $provider,
                'model' => $provider === 'a1111' ? 'stable-diffusion' : $model,
                'prompt' => $prompt,
                'disk' => $disk,
                'path' => $path,
                'absolute_path' => $absolute,
                'bytes' => strlen($bytes),
                'width' => $encoded['width'] ?? $width,
                'height' => $encoded['height'] ?? $height,
                'mime' => 'image/png',
            ],
            'message' => "Image step completed with {$provider} ({$width}×{$height}, ".strlen($bytes).' bytes).',
        ];
    }

    /**
     * @param  array<string, mixed>  $config
     * @return array{base64: string, width?: int, height?: int}|array{error: string}
     */
    private function callA1111(string $baseUrl, string $prompt, string $negative, array $config, int $width, int $height, int $timeout): array
    {
        $payload = [
            'prompt' => $prompt,
            'negative_prompt' => $negative,
            'width' => $width,
            'height' => $height,
            'steps' => isset($config['steps']) && is_numeric($config['steps']) ? (int) $config['steps'] : 25,
            'cfg_scale' => isset($config['cfg_scale']) && is_numeric($config['cfg_scale']) ? (float) $config['cfg_scale'] : 7.0,
            'seed' => isset($config['seed']) && is_numeric($config['seed']) ? (int) $config['seed'] : -1,
            'batch_size' => 1,
            'n_iter' => 1,
        ];

        $response = Outbound::client($timeout)->acceptJson()->asJson()
            ->post($baseUrl.'/sdapi/v1/txt2img', $payload);

        if (! $response->successful()) {
            return ['error' => 'a1111 returned HTTP '.$response->status().': '.mb_substr($response->body(), 0, 400)];
        }

        $image = $response->json('images.0');

        if (! is_string($image) || $image === '') {
            return ['error' => 'Unexpected response from a1111: no image returned (is --api enabled on the WebUI?).'];
        }

        return ['base64' => $image, 'width' => $width, 'height' => $height];
    }

    /**
     * @return array{base64: string, width?: int, height?: int}|array{error: string}
     */
    private function callOpenAiCompatible(
        string $provider,
        string $baseUrl,
        string $apiKey,
        string $model,
        string $prompt,
        string $size,
        int $timeout
    ): array {
        $payload = [
            'model' => $model,
            'prompt' => $prompt,
            'n' => 1,
            'size' => $size,
            'response_format' => 'b64_json',
        ];

        $request = Outbound::client($timeout)->acceptJson()->asJson();

        if ($apiKey !== '') {
            $request = $request->withToken($apiKey);
        }

        $response = $request->post($baseUrl.'/images/generations', $payload);

        if (! $response->successful()) {
            return ['error' => "{$provider} returned HTTP {$response->status()}: ".mb_substr($response->body(), 0, 400)];
        }

        $base64 = $response->json('data.0.b64_json');

        if (! is_string($base64) || $base64 === '') {
            // Some compatible servers ignore response_format and return a URL.
            $url = $response->json('data.0.url');

            if (is_string($url) && $url !== '') {
                // The URL is the server's, not the author's: a compatible
                // endpoint can answer anything, including the instance's
                // metadata service. Judge it before fetching, and let the
                // failure name the server rather than the address alone.
                if ($reason = HttpTargetGuard::rejection($url)) {
                    return ['error' => "{$provider} returned an image URL this instance refuses to fetch. {$reason}"];
                }

                $file = Outbound::client($timeout)->get($url);

                if (! $file->successful()) {
                    // A 3xx is a refusal here, not a payload: the guard judged
                    // the URL that was written down, and a redirect would take
                    // the request somewhere nobody checked.
                    return ['error' => "{$provider} returned an image URL that could not be fetched ({$file->status()})."];
                }

                return [
                    'base64' => base64_encode($file->body()),
                    'width' => (int) explode('x', $size)[0],
                    'height' => (int) (explode('x', $size)[1] ?? 0),
                ];
            }

            return ['error' => "Unexpected response from {$provider}: no image data returned."];
        }

        return [
            'base64' => $base64,
            'width' => (int) explode('x', $size)[0],
            'height' => (int) (explode('x', $size)[1] ?? 0),
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            [
                'key' => 'provider',
                'label' => 'Provider',
                'type' => 'select',
                'default' => 'a1111',
                'options' => [
                    ['value' => 'a1111', 'label' => 'Stable Diffusion WebUI (local, /sdapi/v1/txt2img)'],
                    ['value' => 'openai', 'label' => 'OpenAI — /v1/images/generations'],
                    ['value' => 'custom', 'label' => 'Custom — any OpenAI-compatible endpoint'],
                ],
                'help' => 'Local first: A1111 needs no key. `custom` is for LocalAI, a proxy, or a remote server exposing the images route.',
            ],
            [
                'key' => 'base_url',
                'label' => 'Base URL',
                'type' => 'text',
                'placeholder' => 'http://127.0.0.1:7860',
                'help' => 'Required for `custom`. For `openai`, leave empty to use api.openai.com.',
            ],
            [
                'key' => 'api_key',
                'label' => 'API key',
                'type' => 'password',
                'placeholder' => 'unused by a1111',
                'help' => 'Or define OPENAI_API_KEY in the backend environment. Never hard-coded.',
            ],
            [
                'key' => 'model',
                'label' => 'Model',
                'type' => 'text',
                'placeholder' => 'gpt-image-1',
                'help' => 'Ignored by a1111, which uses whatever checkpoint the WebUI has loaded.',
            ],
            [
                'key' => 'prompt',
                'label' => 'Prompt',
                'type' => 'textarea',
                'required' => true,
                'placeholder' => '{{response}}',
                'help' => 'Usually the text produced by the step before it.',
            ],
            [
                'key' => 'negative_prompt',
                'label' => 'Negative prompt',
                'type' => 'textarea',
                'help' => 'a1111 only.',
            ],
            [
                'key' => 'size',
                'label' => 'Size',
                'type' => 'select',
                'default' => '512x512',
                'options' => [
                    ['value' => '256x256', 'label' => '256 × 256'],
                    ['value' => '512x512', 'label' => '512 × 512'],
                    ['value' => '768x768', 'label' => '768 × 768'],
                    ['value' => '1024x1024', 'label' => '1024 × 1024'],
                ],
            ],
            ['key' => 'steps', 'label' => 'Sampling steps', 'type' => 'number', 'default' => 25, 'help' => 'a1111 only.'],
            ['key' => 'cfg_scale', 'label' => 'CFG scale', 'type' => 'number', 'default' => 7, 'help' => 'a1111 only.'],
            ['key' => 'seed', 'label' => 'Seed', 'type' => 'number', 'default' => -1, 'help' => '-1 = random.'],
            [
                'key' => 'disk',
                'label' => 'Disk',
                'type' => 'text',
                'default' => 'local',
                'help' => 'A disk declared in config/filesystems.php. The file lands in workless/images/.',
            ],
            ['key' => 'timeout', 'label' => 'Timeout (s)', 'type' => 'number', 'default' => 120],
        ];
    }
}
