<?php

namespace App\Services\StepRunner;

use App\Support\ConnectionFailure;
use App\Support\Outbound;
use App\Support\StepBudget;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Log;

/**
 * Send a WhatsApp message.
 *
 * Two transports, because they answer two different questions:
 *
 * - `cloud` is Meta's official WhatsApp Cloud API. It is stable and free within
 *   its conversation allowance, but it needs a Meta app, a business phone number
 *   and a token — and free-form text only reaches someone who wrote to you in
 *   the last 24 hours. Outside that window you must send an approved *template*,
 *   which is why `mode=template` exists here.
 * - `bridge` posts to any small HTTP gateway you host (whatsmeow, a Baileys
 *   service, your own). No Meta account, no key — but it is an unofficial client:
 *   WhatsApp can restrict the number. That risk belongs to whoever runs it, so
 *   the step says so instead of pretending it is invisible.
 *
 * Tokens are never echoed: failures report the status and the API's own message,
 * never the request URL or the Authorization header.
 */
class WhatsAppRunner implements DescribesConfig, HasOutboundEffect, StepRunnerInterface
{
    use InterpolatesInput;

    private const TEXT_LIMIT = 4096;

    private const GRAPH = 'https://graph.facebook.com/v21.0';

    private const PROVIDERS = ['cloud', 'bridge'];

    public function run(array $input, array $config): array
    {
        // A stored workflow may predate the rule enforced where it was written.
        if ($over = StepBudget::violation('whatsapp_message', $config)) {
            return [
                'success' => false,
                'error' => $over,
            ];
        }

        $provider = strtolower(trim((string) ($config['provider'] ?? 'bridge')));

        if (! in_array($provider, self::PROVIDERS, true)) {
            return [
                'success' => false,
                'error' => "Unsupported WhatsApp provider '{$provider}'. Supported: ".implode(', ', self::PROVIDERS).'.',
            ];
        }

        $to = trim($this->interpolate((string) ($config['to'] ?? ''), $input));

        if ($to === '') {
            return ['success' => false, 'error' => 'A recipient (to) is required, in E.164 without the plus sign: 22890000000.'];
        }

        $mode = strtolower(trim((string) ($config['mode'] ?? 'text')));

        if (! in_array($mode, ['text', 'template'], true)) {
            return ['success' => false, 'error' => "Unknown mode '{$mode}': use text or template."];
        }

        $timeout = isset($config['timeout']) && is_numeric($config['timeout'])
            ? max(1, (int) $config['timeout'])
            : 20;

        try {
            return $provider === 'bridge'
                ? $this->sendThroughBridge($to, $mode, $input, $config, $timeout)
                : $this->sendThroughCloud($to, $mode, $input, $config, $timeout);
        } catch (ConnectionException $e) {
            $reason = ConnectionFailure::summary($e);

            Log::warning('WhatsAppRunner: connection failed', [
                'provider' => $provider,
                'error' => $reason,
            ]);

            return ['success' => false, 'error' => "Could not reach the WhatsApp {$provider} transport: ".$reason];
        }
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function sendThroughCloud(string $to, string $mode, array $input, array $config, int $timeout): array
    {
        $token = trim((string) ($config['token'] ?? ''));

        if ($token === '') {
            $token = trim((string) config('services.whatsapp.token', env('WHATSAPP_TOKEN', '')));
        }

        $phoneNumberId = trim((string) ($config['phone_number_id'] ?? ''));

        if ($token === '') {
            return ['success' => false, 'error' => 'Missing WhatsApp Cloud token. Set it on the step or define WHATSAPP_TOKEN.'];
        }

        if ($phoneNumberId === '') {
            return ['success' => false, 'error' => 'The Cloud API needs the phone_number_id shown in your Meta app (WhatsApp → API Setup).'];
        }

        $digits = preg_replace('/\D+/', '', $to) ?? '';

        if (strlen($digits) < 6 || strlen($digits) > 15) {
            return ['success' => false, 'error' => "Recipient '{$to}' is not a valid E.164 number."];
        }

        if ($mode === 'template') {
            $template = trim((string) ($config['template_name'] ?? ''));

            if ($template === '') {
                return ['success' => false, 'error' => 'mode=template needs a template_name (an approved template in your Meta app).'];
            }

            $payload = [
                'messaging_product' => 'whatsapp',
                'to' => $digits,
                'type' => 'template',
                'template' => [
                    'name' => $template,
                    'language' => ['code' => trim((string) ($config['language'] ?? 'en')) ?: 'en'],
                ],
            ];

            $params = $this->interpolate((string) ($config['template_params'] ?? ''), $input);
            if (trim($params) !== '') {
                $payload['template']['components'] = [[
                    'type' => 'body',
                    'parameters' => array_map(
                        fn (string $value) => ['type' => 'text', 'text' => trim($value)],
                        explode(',', $params)
                    ),
                ]];
            }
        } else {
            $text = trim($this->interpolate((string) ($config['text'] ?? ''), $input));

            if ($text === '') {
                return ['success' => false, 'error' => 'A message text is required.'];
            }

            if (mb_strlen($text) > self::TEXT_LIMIT) {
                $text = mb_substr($text, 0, self::TEXT_LIMIT - 1).'…';
            }

            $payload = [
                'messaging_product' => 'whatsapp',
                'recipient_type' => 'individual',
                'to' => $digits,
                'type' => 'text',
                'text' => ['body' => $text, 'preview_url' => false],
            ];
        }

        $response = Outbound::client($timeout)->withToken($token)->acceptJson()->asJson()
            ->post(self::GRAPH.'/'.$phoneNumberId.'/messages', $payload);

        if (! $response->successful()) {
            return $this->failure('cloud', $response);
        }

        $message = $response->json('messages.0') ?? [];

        return [
            'success' => true,
            'data' => [
                'channel' => 'whatsapp',
                'provider' => 'cloud',
                'mode' => $mode,
                'to' => $digits,
                'message_id' => $message['id'] ?? null,
            ],
            'message' => 'WhatsApp message sent through the Cloud API.',
        ];
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function sendThroughBridge(string $to, string $mode, array $input, array $config, int $timeout): array
    {
        $baseUrl = rtrim(trim((string) ($config['base_url'] ?? '')), '/');

        if ($baseUrl === '') {
            return [
                'success' => false,
                'error' => 'The bridge transport needs a base_url, for example http://host.docker.internal:3010.',
            ];
        }

        // Same rule as `http_request`: a member writes this URL, so a private
        // address is refused unless the operator opted in.
        if ($reason = HttpTargetGuard::rejection($baseUrl)) {
            return [
                'success' => false,
                'error' => $reason.' Point base_url at a reachable bridge, or set '
                    .'WORKLESS_HTTP_ALLOW_PRIVATE=true on an instance meant to reach its own network.',
            ];
        }

        $text = trim($this->interpolate((string) ($config['text'] ?? ''), $input));

        if ($mode === 'template') {
            // A self-hosted bridge has no template registry: the template name is
            // only meaningful to Meta. Say that instead of sending a name.
            return [
                'success' => false,
                'error' => 'mode=template is a Cloud API concept; a bridge sends free text. Use mode=text.',
            ];
        }

        if ($text === '') {
            return ['success' => false, 'error' => 'A message text is required.'];
        }

        // The bridge URL is the author's: no redirect may take the message —
        // or the bearer secret — somewhere the guard never judged.
        $request = Outbound::client($timeout)->acceptJson()->asJson();

        $secret = trim((string) ($config['secret'] ?? ''));
        if ($secret !== '') {
            $request = $request->withToken($secret);
        }

        $response = $request->post($baseUrl.'/message', ['to' => $to, 'text' => $text]);

        if (! $response->successful()) {
            return $this->failure('bridge', $response);
        }

        return [
            'success' => true,
            'data' => [
                'channel' => 'whatsapp',
                'provider' => 'bridge',
                'mode' => 'text',
                'to' => $to,
                'message_id' => $response->json('id') ?? $response->json('message_id'),
            ],
            'message' => 'WhatsApp message sent through the bridge.',
        ];
    }

    private function failure(string $provider, Response $response): array
    {
        $body = mb_substr($response->body(), 0, 400);
        $message = $response->json('error.message') ?? $body;

        Log::warning('WhatsAppRunner: transport returned an error', [
            'provider' => $provider,
            'status' => $response->status(),
            'body' => $body,
        ]);

        return [
            'success' => false,
            'status' => $response->status(),
            'error' => "WhatsApp {$provider} returned HTTP {$response->status()}: {$message}",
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
                'label' => 'Transport',
                'type' => 'select',
                'default' => 'bridge',
                'options' => [
                    ['value' => 'bridge', 'label' => 'Bridge HTTP auto-hébergé (non officiel)'],
                    ['value' => 'cloud', 'label' => 'Cloud API (Meta, officiel)'],
                ],
                'help' => 'Bridge : pas de compte ni de clé, mais WhatsApp peut restreindre le numéro — c\'est à vous d\'assumer. Cloud : compte Meta + numéro professionnel, gratuit dans le quota, stable.',
            ],
            [
                'key' => 'phone_number_id',
                'label' => 'Phone number ID',
                'type' => 'text',
                'placeholder' => '109xxxxxxxxxxxx',
                'help' => 'Cloud uniquement : WhatsApp → API Setup dans votre app Meta.',
            ],
            [
                'key' => 'token',
                'label' => 'Token',
                'type' => 'password',
                'help' => 'Cloud uniquement. Ou définissez WHATSAPP_TOKEN dans l\'environnement du backend.',
            ],
            [
                'key' => 'base_url',
                'label' => 'Bridge URL',
                'type' => 'text',
                'placeholder' => 'http://host.docker.internal:3010',
                'help' => 'Bridge uniquement : votre passerelle, qui doit répondre à POST /message avec {to, text}.',
            ],
            [
                'key' => 'secret',
                'label' => 'Bridge secret',
                'type' => 'password',
                'help' => 'Bridge uniquement, optionnel : envoyé en Bearer si votre passerelle le vérifie.',
            ],
            [
                'key' => 'to',
                'label' => 'To',
                'type' => 'text',
                'placeholder' => '22890000000',
                'required' => true,
                'help' => 'Numéro au format international, sans le +. Peut venir de l\'entrée : {{phone}}.',
            ],
            [
                'key' => 'mode',
                'label' => 'Mode',
                'type' => 'select',
                'default' => 'text',
                'options' => [
                    ['value' => 'text', 'label' => 'Texte libre'],
                    ['value' => 'template', 'label' => 'Template approuvé'],
                ],
                'help' => 'Le texte libre n\'atteint quelqu\'un que s\'il vous a écrit dans les 24 h (Cloud). Au-delà, il faut un template.',
            ],
            ['key' => 'text', 'label' => 'Message', 'type' => 'textarea', 'placeholder' => 'Le run {{status}} est terminé.'],
            [
                'key' => 'template_name',
                'label' => 'Template name',
                'type' => 'text',
                'placeholder' => 'run_finished',
                'help' => 'Cloud, mode template : le nom exact du template approuvé.',
            ],
            ['key' => 'language', 'label' => 'Template language', 'type' => 'text', 'placeholder' => 'fr', 'default' => 'en'],
            [
                'key' => 'template_params',
                'label' => 'Template variables',
                'type' => 'text',
                'placeholder' => '{{status}}, {{workflow}}',
                'help' => 'Cloud, mode template : les variables du corps, séparées par des virgules.',
            ],
            ['key' => 'timeout', 'label' => 'Timeout (secondes)', 'type' => 'number', 'default' => 20],
        ];
    }

    /**
     * This step leaves the machine: the effect ledger must not let a replay
     * send it a second time.
     */
    public function effectKind(): string
    {
        return 'whatsapp';
    }
}
