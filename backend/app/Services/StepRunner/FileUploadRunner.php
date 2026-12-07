<?php

namespace App\Services\StepRunner;

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Write a file to one of the configured filesystem disks.
 *
 * Defaults to the private "local" disk. The disk must already exist in
 * config/filesystems.php: the step never invents an adapter or a path outside it.
 */
class FileUploadRunner implements DescribesConfig, StepRunnerInterface
{
    use InterpolatesInput;

    public function run(array $input, array $config): array
    {
        $disk = trim((string) ($config['disk'] ?? 'local'));

        if (! array_key_exists($disk, config('filesystems.disks', []))) {
            return ['success' => false, 'error' => "Unknown filesystem disk '{$disk}'."];
        }

        $path = ltrim($this->interpolate((string) ($config['path'] ?? ''), $input), '/');

        if ($path === '') {
            return ['success' => false, 'error' => 'A destination path is required.'];
        }

        if (str_ends_with($path, '/')) {
            $filename = trim((string) ($config['filename'] ?? ''));

            if ($filename === '') {
                $filename = 'upload-'.now()->format('Ymd-His').'-'.bin2hex(random_bytes(4)).'.txt';
            }

            $path .= $this->interpolate($filename, $input);
        }

        if (preg_match('#(^|/)\.\.(/|$)#', $path)) {
            return ['success' => false, 'error' => 'Path traversal is not allowed.'];
        }

        $content = (string) ($config['content'] ?? '');

        if (empty($config['raw'])) {
            $content = $this->interpolate($content, $input);
        }

        if (! empty($config['base64'])) {
            $decoded = base64_decode($content, true);

            if ($decoded === false) {
                return ['success' => false, 'error' => 'content is not valid base64.'];
            }

            $content = $decoded;
        }

        $options = [];

        if (! empty($config['visibility'])) {
            $options['visibility'] = in_array($config['visibility'], ['private', 'public'], true)
                ? $config['visibility']
                : 'private';
        }

        try {
            $storage = Storage::disk($disk);
            $written = $storage->put($path, $content, $options);
        } catch (\Throwable $e) {
            Log::warning('FileUploadRunner: write failed', [
                'disk' => $disk,
                'path' => $path,
                'error' => $e->getMessage(),
            ]);

            return ['success' => false, 'error' => 'Could not write the file: '.$e->getMessage()];
        }

        if (! $written) {
            return ['success' => false, 'error' => "The '{$disk}' disk refused the write."];
        }

        return [
            'success' => true,
            'data' => [
                'disk' => $disk,
                'path' => $path,
                'bytes' => strlen($content),
                'url' => $this->publicUrl($storage, $disk, $path),
            ],
            'message' => "File written to {$disk}:{$path}.",
        ];
    }

    private function publicUrl($storage, string $disk, string $path): ?string
    {
        try {
            return $storage->url($path);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'disk', 'label' => 'Disk', 'type' => 'text', 'placeholder' => 'local', 'help' => 'Un disque déclaré dans config/filesystems.php ; l\'étape n\'en invente pas.'],
            ['key' => 'path', 'label' => 'Path', 'type' => 'text', 'placeholder' => 'exports/report.csv', 'help' => 'Un chemin qui finit par / prend le nom de fichier ci-dessous.'],
            ['key' => 'filename', 'label' => 'Filename (si le chemin finit par /)', 'type' => 'text', 'placeholder' => 'report.csv'],
            ['key' => 'content', 'label' => 'Content', 'type' => 'textarea', 'placeholder' => '{{response}}'],
            ['key' => 'base64', 'label' => 'Content is base64', 'type' => 'select', 'options' => [['value' => '', 'label' => 'Non'], ['value' => '1', 'label' => 'Oui']]],
        ];
    }
}
