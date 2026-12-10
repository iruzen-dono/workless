<?php

namespace Tests\Feature;

use App\Services\StepRunner\EmailRunner;
use Tests\TestCase;

/**
 * An attachment is a file the engine produced, not a path a member types.
 *
 * `is_file()` said yes to everything the worker can read — `/proc/self/environ`,
 * the logs, another workspace's images — and the recipient is a member's field,
 * so the step was a file-exfiltration primitive (#159).
 */
class EmailAttachmentTest extends TestCase
{
    public function test_a_file_outside_the_engine_storage_is_refused(): void
    {
        // A real file, so the refusal cannot be mistaken for "not found": it
        // exists, and it is outside storage/app.
        $outside = sys_get_temp_dir().DIRECTORY_SEPARATOR.'outside-probe-'.bin2hex(random_bytes(4)).'.txt';
        file_put_contents($outside, 'secret');

        try {
            $result = (new EmailRunner)->run([], [
                'to' => 'ops@workless.test',
                'subject' => 'probe',
                'body' => 'probe',
                'attach' => $outside,
            ]);

            $this->assertFalse($result['success']);
            $this->assertStringContainsString("outside the engine's storage", $result['error']);
        } finally {
            @unlink($outside);
        }
    }

    public function test_the_parent_directory_of_storage_is_not_enough(): void
    {
        $outside = storage_path('probe-outside.txt');
        file_put_contents($outside, 'secret');

        try {
            $result = (new EmailRunner)->run([], [
                'to' => 'ops@workless.test',
                'subject' => 'probe',
                'body' => 'probe',
                'attach' => $outside,
            ]);

            $this->assertFalse($result['success']);
            $this->assertStringContainsString("outside the engine's storage", $result['error']);
        } finally {
            @unlink($outside);
        }
    }

    public function test_a_file_the_engine_produced_is_attached(): void
    {
        $path = storage_path('app/probe-attachment.txt');
        @mkdir(dirname($path), 0777, true);
        file_put_contents($path, 'hello');

        try {
            $result = (new EmailRunner)->run([], [
                'to' => 'ops@workless.test',
                'subject' => 'probe',
                'body' => 'probe',
                'attach' => $path,
            ]);

            $this->assertTrue($result['success'], $result['error'] ?? '');
            $this->assertSame(realpath($path), $result['attached']);
        } finally {
            @unlink($path);
        }
    }

    public function test_a_missing_attachment_still_says_so(): void
    {
        $result = (new EmailRunner)->run([], [
            'to' => 'ops@workless.test',
            'subject' => 'probe',
            'body' => 'probe',
            'attach' => storage_path('app/does-not-exist.txt'),
        ]);

        $this->assertFalse($result['success']);
        $this->assertStringContainsString('Attachment not found', $result['error']);
    }
}
