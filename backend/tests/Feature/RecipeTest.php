<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\TeamMember;
use App\Models\User;
use App\Models\Workflow;
use App\Models\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * docs/recipes/ holds three workflows a visitor can import. They are real files
 * in the repo, so they rot the moment the importer changes shape: each one is
 * imported here and its graph is asserted against the file (#9).
 */
class RecipeTest extends TestCase
{
    use RefreshDatabase;

    private Workspace $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->workspace = Workspace::factory()->create();
        $team = Team::factory()->create(['workspace_id' => $this->workspace->id]);
        TeamMember::factory()->create(['team_id' => $team->id, 'user_id' => $user->id, 'role' => 'admin']);
        Sanctum::actingAs($user);
    }

    /**
     * @return array<string, array{string}>
     */
    public static function recipes(): array
    {
        $names = [];

        // A data provider runs before the app boots: no base_path() here, only
        // a filesystem path from this file.
        $directory = dirname(__DIR__, 3).'/docs/recipes';

        foreach (glob($directory.'/*.json') ?: [] as $file) {
            $names[basename($file, '.json')] = [basename($file, '.json')];
        }

        return $names;
    }

    #[DataProvider('recipes')]
    public function test_a_recipe_imports_with_the_graph_it_documents(string $name): void
    {
        $payload = $this->payload($name);

        $response = $this->postJson('/api/workflows/import', $payload)->assertStatus(201);

        $workflow = Workflow::findOrFail($response->json('data.id'));
        $steps = $workflow->steps()->orderBy('id')->get();
        $connections = $workflow->stepConnections()->get();

        $this->assertSame(count($payload['steps']), $steps->count());
        $this->assertSame(count($payload['connections'] ?? []), $connections->count());
        $this->assertSame(
            array_column($payload['steps'], 'step_type'),
            $steps->pluck('step_type')->all()
        );

        $ids = $steps->pluck('id')->all();

        foreach ($payload['connections'] ?? [] as $connection) {
            $this->assertDatabaseHas('step_connections', [
                'workflow_id' => $workflow->id,
                'source_step_id' => $ids[$connection['source_step_index']],
                'target_step_id' => $ids[$connection['target_step_index']],
                'type' => $connection['type'] ?? 'success',
            ]);
        }
    }

    public function test_every_recipe_file_is_linked_from_the_recipe_page(): void
    {
        $page = (string) file_get_contents(base_path('../docs/recipes.md'));

        foreach (array_keys(self::recipes()) as $name) {
            $this->assertStringContainsString($name.'.json', $page, "docs/recipes.md does not link {$name}.json.");
        }
    }

    public function test_a_recipe_with_an_unknown_step_type_is_refused_without_writing_anything(): void
    {
        $payload = $this->payload('hourly-uptime-probe');
        $payload['name'] = 'Broken copy';
        $payload['steps'][1]['step_type'] = 'htp_request';

        $this->postJson('/api/workflows/import', $payload)->assertStatus(422);

        $this->assertSame(0, Workflow::where('name', 'Broken copy')->count());
        $this->assertSame(0, Workflow::count());
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(string $name): array
    {
        $path = base_path('../docs/recipes/'.$name.'.json');

        $this->assertFileExists($path, "docs/recipes/{$name}.json is missing.");

        $payload = json_decode((string) file_get_contents($path), true);

        $this->assertIsArray($payload, "docs/recipes/{$name}.json is not valid JSON.");

        return $payload;
    }
}
