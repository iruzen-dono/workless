<?php

namespace App\Services\StepRunner;

use Illuminate\Support\Facades\Log;

class ApprovalRunner implements DescribesConfig, StepRunnerInterface
{
    public function run(array $input, array $config): array
    {
        $message = $config['message'] ?? 'Do you approve this action?';
        $approvalOptions = $config['approval_options'] ?? ['approve', 'reject'];

        // Check if there's an existing approval request for this step/execution
        // The execution_id is NOT available in the runner — we need it from context
        // This runner creates/signals that approval is needed

        Log::info('ApprovalRunner: Approval requested', [
            'message' => $message,
            'options' => $approvalOptions,
        ]);

        return [
            'success' => true,
            'status' => 'pending_approval',
            'data' => [
                'message' => $message,
                'options' => $approvalOptions,
                'input_snapshot' => $input,
            ],
            'approval_required' => true,
            'approval_message' => $message,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function describe(): array
    {
        return [
            ['key' => 'message', 'label' => 'Message', 'type' => 'textarea', 'placeholder' => 'Message à destination du valideur…'],
            ['key' => 'approval_options', 'label' => 'Approval Options', 'type' => 'select', 'options' => [['value' => 'single', 'label' => 'Un valideur'], ['value' => 'any', 'label' => 'N\'importe lequel'], ['value' => 'all', 'label' => 'Tous']]],
        ];
    }
}
