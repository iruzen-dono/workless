<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\QueueMonitorController;
use App\Models\Execution;
use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * `failed_jobs` is one table for the whole instance, and the page used to read
 * it as-is: a member of one workspace saw the class, the queue and the
 * exception message of every other workspace's failures — and "retry all"
 * emptied the table for everyone.
 */
class QueueMonitorScopeTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @return array{0: Workspace, 1: Execution, 2: User}
     */
    private function tenant(): array
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $workspace->id]);

        TeamMember::factory()->create([
            'team_id' => $team->id,
            'user_id' => $user->id,
            'role' => 'admin',
        ]);

        $workflow = Workflow::factory()->create(['workspace_id' => $workspace->id]);
        $execution = Execution::factory()->create(['workflow_id' => $workflow->id]);

        return [$workspace, $execution, $user];
    }

    /**
     * A row shaped like the one Laravel writes: the workspace is only knowable
     * through `data.command`, the serialized `DispatcherJob` carrying its
     * execution id.
     */
    private function failedJob(Execution $execution, string $uuid, string $message = 'RuntimeException: boom'): void
    {
        DB::table('failed_jobs')->insert([
            'uuid' => $uuid,
            'connection' => 'sync',
            'queue' => 'default',
            'payload' => json_encode([
                'uuid' => $uuid,
                'displayName' => 'App\\Jobs\\DispatcherJob',
                'job' => 'Illuminate\\Queue\\CallQueuedHandler@call',
                'data' => [
                    'commandName' => 'App\\Jobs\\DispatcherJob',
                    'command' => 'O:24:"App\\Jobs\\DispatcherJob":2:{s:11:"executionId";i:'.$execution->id.';s:3:"job";N;}',
                ],
            ]),
            'exception' => $message,
            'failed_at' => now(),
        ]);
    }

    public function test_a_member_only_sees_the_failed_jobs_of_their_workspace(): void
    {
        [, $mine, $user] = $this->tenant();
        [, $theirs] = $this->tenant();

        $this->failedJob($mine, 'aaaaaaaa-0000-0000-0000-000000000001');
        $this->failedJob($theirs, 'bbbbbbbb-0000-0000-0000-000000000002', 'RuntimeException: their secret');

        // A payload that names no execution belongs to nobody: it is hidden
        // rather than shown to every tenant.
        DB::table('failed_jobs')->insert([
            'uuid' => 'cccccccc-0000-0000-0000-000000000003',
            'connection' => 'sync',
            'queue' => 'default',
            'payload' => json_encode(['displayName' => 'App\\Jobs\\SomethingElse']),
            'exception' => 'RuntimeException: orphan',
            'failed_at' => now(),
        ]);

        Sanctum::actingAs($user);

        $response = $this->getJson('/api/queue/failed')->assertOk();

        $this->assertSame(1, $response->json('total'));
        $this->assertSame('aaaaaaaa-0000-0000-0000-000000000001', $response->json('data.0.uuid'));
    }

    public function test_forget_all_only_removes_the_callers_jobs(): void
    {
        [, $mine, $user] = $this->tenant();
        [, $theirs] = $this->tenant();

        $this->failedJob($mine, 'aaaaaaaa-0000-0000-0000-000000000001');
        $this->failedJob($theirs, 'bbbbbbbb-0000-0000-0000-000000000002');

        Sanctum::actingAs($user);

        $this->deleteJson('/api/queue/failed/all')->assertOk();

        $this->assertFalse(DB::table('failed_jobs')->where('uuid', 'aaaaaaaa-0000-0000-0000-000000000001')->exists());
        $this->assertTrue(DB::table('failed_jobs')->where('uuid', 'bbbbbbbb-0000-0000-0000-000000000002')->exists());
    }

    public function test_retry_all_with_nothing_of_ours_does_not_touch_the_other_workspace(): void
    {
        [, , $user] = $this->tenant();
        [, $theirs] = $this->tenant();
        $this->failedJob($theirs, 'bbbbbbbb-0000-0000-0000-000000000002');

        Sanctum::actingAs($user);

        $this->postJson('/api/queue/failed/all/retry')
            ->assertOk()
            ->assertJson(['message' => 'No failed job to requeue.']);

        $this->assertTrue(DB::table('failed_jobs')->where('uuid', 'bbbbbbbb-0000-0000-0000-000000000002')->exists());
    }

    /**
     * The table is instance-wide and each row carries a payload; reading all of
     * it makes the page's memory follow the backlog it is meant to diagnose
     * (#157). The window is bounded, and the response says when it was hit.
     */
    public function test_the_failed_list_reads_a_bounded_window_and_says_when_it_is_partial(): void
    {
        [, $execution, $user] = $this->tenant();

        $this->bulkFailedJobs($execution, QueueMonitorController::SCAN_LIMIT + 5);

        Sanctum::actingAs($user);

        $queries = [];
        DB::listen(function ($query) use (&$queries): void {
            $queries[] = $query->sql;
        });

        $response = $this->getJson('/api/queue/failed?per_page=10')->assertOk();

        $this->assertTrue($response->json('meta.truncated'), 'the window was hit, the response must say so');
        $this->assertLessThanOrEqual(10, count($response->json('data')), 'a page is a page');

        $reads = array_values(array_filter(
            $queries,
            static fn (string $sql): bool => str_contains($sql, 'failed_jobs') && str_starts_with(strtolower(ltrim($sql)), 'select')
        ));

        $this->assertNotEmpty($reads, 'the list must read failed_jobs');
        $this->assertMatchesRegularExpression('/limit\s+'.QueueMonitorController::SCAN_LIMIT.'/i', $reads[0], 'the SQL itself is bounded');
    }

    public function test_a_small_backlog_is_not_truncated(): void
    {
        [, $execution, $user] = $this->tenant();
        $this->failedJob($execution, 'aaaaaaaa-0000-0000-0000-000000000001');

        Sanctum::actingAs($user);

        $this->getJson('/api/queue/failed')
            ->assertOk()
            ->assertJsonPath('meta.truncated', false);
    }

    /**
     * Builds rows directly: 1005 calls to the factory helper would be 1005
     * inserts for the same assertion.
     */
    private function bulkFailedJobs(Execution $execution, int $count): void
    {
        $rows = [];

        for ($i = 0; $i < $count; $i++) {
            $uuid = sprintf('bulk-%04d-0000-0000-0000-000000000000', $i);

            $rows[] = [
                'uuid' => $uuid,
                'connection' => 'sync',
                'queue' => 'default',
                'payload' => json_encode([
                    'uuid' => $uuid,
                    'displayName' => 'App\\Jobs\\DispatcherJob',
                    'job' => 'Illuminate\\Queue\\CallQueuedHandler@call',
                    'data' => [
                        'commandName' => 'App\\Jobs\\DispatcherJob',
                        'command' => 'O:24:"App\\Jobs\\DispatcherJob":1:{s:11:"executionId";i:'.$execution->id.';}',
                    ],
                ]),
                'exception' => 'RuntimeException: boom',
                'failed_at' => now()->subMinutes($count - $i),
            ];
        }

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('failed_jobs')->insert($chunk);
        }
    }

    public function test_a_foreign_job_answers_like_an_unknown_one(): void
    {
        [, , $user] = $this->tenant();
        [, $theirs] = $this->tenant();
        $this->failedJob($theirs, 'bbbbbbbb-0000-0000-0000-000000000002');

        Sanctum::actingAs($user);

        $this->deleteJson('/api/queue/failed/bbbbbbbb-0000-0000-0000-000000000002')->assertNotFound();
        $this->postJson('/api/queue/failed/bbbbbbbb-0000-0000-0000-000000000002/retry')->assertNotFound();

        $this->assertTrue(DB::table('failed_jobs')->where('uuid', 'bbbbbbbb-0000-0000-0000-000000000002')->exists());
    }
}
