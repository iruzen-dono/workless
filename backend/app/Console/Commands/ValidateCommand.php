<?php

namespace App\Console\Commands;

use App\Services\StepRunner\StepRunnerService;
use App\Support\StepBudget;
use Illuminate\Console\Command;

/**
 * Checks a workflow export before it becomes a workflow.
 *
 * The API validates on import and the engine fails at the first run, but neither
 * is convenient when the file lives in a repository: this answers "does this
 * definition hold up" without touching the database. It checks what the import
 * checks — known types, real connection indices, acyclic graph — and says every
 * problem at once instead of the first.
 */
class ValidateCommand extends Command
{
    protected $signature = 'workless:validate
        {file : Path to a workflow export JSON}
        {--json : Machine-readable output}';

    protected $description = 'Validate a workflow definition file without importing it.';

    public function handle(StepRunnerService $runners): int
    {
        $path = (string) $this->argument('file');

        if (! is_file($path)) {
            $this->error("File not found: {$path}");

            return self::INVALID;
        }

        $decoded = json_decode((string) file_get_contents($path), true);

        if (! is_array($decoded)) {
            $this->error('The file is not valid JSON.');

            return self::INVALID;
        }

        // Accept the export as the API returns it (`{data: {...}}`) or the bare
        // object, so a saved response can be validated without editing it.
        $definition = $decoded['data'] ?? $decoded;

        $problems = $this->problems($definition, $runners);

        if ($this->option('json')) {
            $this->line(json_encode([
                'valid' => $problems === [],
                'problems' => $problems,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return $problems === [] ? self::SUCCESS : self::FAILURE;
        }

        if ($problems === []) {
            $this->info('Valid: '.count($definition['steps']).' steps, '.count($definition['connections'] ?? []).' connections.');

            return self::SUCCESS;
        }

        $this->error(count($problems).' problem(s):');
        foreach ($problems as $problem) {
            $this->line('  - '.$problem);
        }

        return self::FAILURE;
    }

    /**
     * @return list<string>
     */
    private function problems(array $definition, StepRunnerService $runners): array
    {
        $problems = [];
        $steps = $definition['steps'] ?? null;

        if (! is_array($steps) || $steps === []) {
            return ['The definition has no steps.'];
        }

        $known = $runners->types();

        foreach ($steps as $index => $step) {
            if (! is_array($step) || ! isset($step['step_type'])) {
                $problems[] = "Step #{$index} has no step_type.";

                continue;
            }

            if (! in_array($step['step_type'], $known, true)) {
                $problems[] = "Step #{$index} uses unknown step_type \"{$step['step_type']}\".";
            }

            if ($over = StepBudget::violation((string) $step['step_type'], (array) ($step['config'] ?? []))) {
                $problems[] = "Step #{$index}: {$over}";
            }
        }

        $edges = [];

        foreach ($definition['connections'] ?? [] as $index => $connection) {
            foreach (['source_step_index', 'target_step_index'] as $side) {
                $target = $connection[$side] ?? null;

                if (! is_int($target) || ! array_key_exists($target, $steps)) {
                    $problems[] = "Connection #{$index} has an invalid {$side}.";

                    continue 2;
                }
            }

            $edges[] = [(int) $connection['source_step_index'], (int) $connection['target_step_index']];
        }

        if ($cycle = $this->findCycle(count($steps), $edges)) {
            $problems[] = 'The graph has a cycle: '.implode(' -> ', $cycle).'.';
        }

        return $problems;
    }

    /**
     * Depth-first search; returns the cycle path when one exists.
     *
     * @param  list<array{0:int,1:int}>  $edges
     * @return list<int>|null
     */
    private function findCycle(int $count, array $edges): ?array
    {
        $adjacency = array_fill(0, $count, []);
        foreach ($edges as [$from, $to]) {
            $adjacency[$from][] = $to;
        }

        $state = array_fill(0, $count, 0); // 0 unvisited, 1 in progress, 2 done
        $stack = [];

        $visit = function (int $node) use (&$visit, &$state, &$stack, $adjacency): ?array {
            $state[$node] = 1;
            $stack[] = $node;

            foreach ($adjacency[$node] as $next) {
                if ($state[$next] === 1) {
                    $start = array_search($next, $stack, true);

                    return array_merge(array_slice($stack, $start), [$next]);
                }

                if ($state[$next] === 0) {
                    $cycle = $visit($next);
                    if ($cycle !== null) {
                        return $cycle;
                    }
                }
            }

            $state[$node] = 2;
            array_pop($stack);

            return null;
        };

        for ($node = 0; $node < $count; $node++) {
            if ($state[$node] === 0) {
                $cycle = $visit($node);
                if ($cycle !== null) {
                    return $cycle;
                }
            }
        }

        return null;
    }
}
