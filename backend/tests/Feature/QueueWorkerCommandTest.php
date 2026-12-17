<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * A worker that listens to the wrong queue is a silent outage: the run stays
 * `pending` for ever and nothing in the logs says why. The dispatcher routes
 * by priority (ExecutionStarter::start → onQueue high|default|low, a manual
 * run defaults to `high`), so every place that starts a worker has to name
 * all three — the compose service and the two docs a human copies from.
 */
class QueueWorkerCommandTest extends TestCase
{
    public function test_the_compose_worker_listens_to_every_priority_queue(): void
    {
        $compose = (string) file_get_contents(base_path('../docker-compose.yml'));

        $this->assertMatchesRegularExpression(
            '/queue:work redis --queue=high,default,low/',
            $compose,
            'The queue-worker service must listen to high, default and low — a manual run is dispatched to high.'
        );
    }

    public function test_the_readme_and_the_spec_say_the_same(): void
    {
        foreach (['../README.md', '../WORKLESS.md'] as $file) {
            $doc = (string) file_get_contents(base_path($file));

            $this->assertStringContainsString('queue:work', $doc, $file);

            $this->assertMatchesRegularExpression(
                '/queue:work[^\n]*--queue=high,default,low/',
                $doc,
                $file.' documents a queue:work command without the three queues.'
            );
        }
    }
}
