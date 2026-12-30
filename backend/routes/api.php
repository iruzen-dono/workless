<?php

use App\Http\Controllers\Api\AnalyticsController;
use App\Http\Controllers\Api\ApiKeyController;
use App\Http\Controllers\Api\ApprovalController;
use App\Http\Controllers\Api\AssistantController;
use App\Http\Controllers\Api\AssistantSettingsController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\ExecutionController;
use App\Http\Controllers\Api\IntegrationController;
use App\Http\Controllers\Api\InvitationController;
use App\Http\Controllers\Api\MemberController;
use App\Http\Controllers\Api\QueueMonitorController;
use App\Http\Controllers\Api\ScheduleController;
use App\Http\Controllers\Api\StepConnectionController;
use App\Http\Controllers\Api\StepController;
use App\Http\Controllers\Api\StepTypeController;
use App\Http\Controllers\Api\TemplateController;
use App\Http\Controllers\Api\WebhookController;
use App\Http\Controllers\Api\WebhookTriggerController;
use App\Http\Controllers\Api\WorkflowController;
use App\Http\Controllers\Api\WorkflowVersionController;
use App\Http\Controllers\Api\WorkspaceController;
use App\Http\Controllers\MetricsController;
use App\Http\Middleware\AuthenticateApiKey;
use App\Http\Middleware\SetCurrentWorkspace;
use Illuminate\Support\Facades\Route;

// ========== Public Routes ==========
Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:register');
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/auth/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:login');
Route::post('/auth/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:login');
Route::post('/webhook/{token}', [WebhookController::class, 'receive'])->middleware('throttle:webhook');

// Prometheus scrape target: aggregate counts only, no token needed (see the
// controller). Disabled with WORKLESS_METRICS_ENABLED=false.
Route::get('/metrics', MetricsController::class)->middleware('throttle:metrics');

// A shared audit document. The URL carries its own signature and expiry, and the
// `s` parameter is the run's share secret, which revocation clears — so a revoked
// link is refused by the controller even though its signature is still valid.
Route::get('/audit/{execution}', [ExecutionController::class, 'sharedAudit'])
    ->middleware(['signed', 'throttle:webhook'])
    ->name('audit.share');

// An invitation link: the token is the capability. Reading it needs no session;
// accepting it does (that route lives in the protected group below).
Route::get('/invitations/{token}', [InvitationController::class, 'show'])->middleware('throttle:api');

// ========== Protected Routes ==========
// AuthenticateApiKey accepts a `wk_…` key or a Sanctum token on the same
// routes; both resolve the workspace the controllers below assume.
Route::middleware([AuthenticateApiKey::class, SetCurrentWorkspace::class, 'throttle:api'])->group(function () {

    // Auth
    Route::get('/auth/me', [AuthController::class, 'me']);

    // Workspaces & members: the active space is a pointer on the user (see
    // SetCurrentWorkspace); an admin invites an existing account by e-mail.
    Route::get('/workspaces', [WorkspaceController::class, 'index']);
    Route::patch('/workspaces/{workspace}', [WorkspaceController::class, 'update']);
    Route::post('/workspaces/{workspace}/switch', [WorkspaceController::class, 'switch']);
    Route::get('/members', [MemberController::class, 'index']);
    Route::post('/members', [MemberController::class, 'store'])->middleware('role:admin');
    Route::patch('/members/{member}', [MemberController::class, 'update'])->middleware('role:admin');
    Route::delete('/members/{member}', [MemberController::class, 'destroy'])->middleware('role:admin');

    // Invitations for addresses without an account: an admin mints a link, the
    // invitee reads it (public route above) and accepts it once signed in.
    Route::get('/invitations', [InvitationController::class, 'index'])->middleware('role:admin');
    Route::post('/invitations', [InvitationController::class, 'store'])->middleware('role:admin');
    Route::delete('/invitations/{invitation}', [InvitationController::class, 'destroy'])->middleware('role:admin');
    Route::post('/invitations/{token}/accept', [InvitationController::class, 'accept']);
    Route::post('/auth/logout', [AuthController::class, 'logout'])->withoutMiddleware([SetCurrentWorkspace::class]);

    // API keys. Admin-only: a key must not mint or revoke keys.
    Route::get('/keys', [ApiKeyController::class, 'index'])->middleware('role:admin');
    Route::post('/keys', [ApiKeyController::class, 'store'])->middleware('role:admin');
    Route::post('/keys/{key}/rotate', [ApiKeyController::class, 'rotate'])->middleware('role:admin');
    Route::delete('/keys/{key}', [ApiKeyController::class, 'destroy'])->middleware('role:admin');

    // Workflows. Deleting one is admin-only; everything else is member-visible.
    Route::apiResource('workflows', WorkflowController::class)->except(['destroy']);
    Route::delete('/workflows/{workflow}', [WorkflowController::class, 'destroy'])->middleware('role:admin');
    Route::post('/workflows/{workflow}/deploy', [WorkflowController::class, 'deploy'])->middleware('role:admin');
    Route::post('/workflows/{workflow}/execute', [WorkflowController::class, 'execute'])->middleware('throttle:api-write');
    Route::post('/workflows/{workflow}/clone', [WorkflowController::class, 'clone']);
    Route::get('/workflows/{workflow}/export', [WorkflowController::class, 'export']);

    // The Assistant: the agent, with this workspace in front of it.
    Route::get('/assistant/messages', [AssistantController::class, 'index']);
    Route::post('/assistant/messages', [AssistantController::class, 'store'])->middleware('throttle:assistant');
    // Same budget as the plain POST: one stream is one agent run, not two.
    Route::post('/assistant/messages/stream', [AssistantController::class, 'stream'])->middleware('throttle:assistant');
    Route::delete('/assistant/messages', [AssistantController::class, 'destroy']);

    // How this workspace powers its Assistant: the instance env, an agent, or
    // a provider key. Readable by members (no secret in the payload), written
    // by admins only.
    Route::get('/assistant/settings', [AssistantSettingsController::class, 'show']);
    Route::put('/assistant/settings', [AssistantSettingsController::class, 'update'])->middleware('role:admin');
    // Try the engine the form describes before saving it: one short prompt
    // through the same transport, admin only.
    Route::post('/assistant/settings/test', [AssistantSettingsController::class, 'test'])->middleware('role:admin');
    Route::delete('/assistant/settings', [AssistantSettingsController::class, 'destroy'])->middleware('role:admin');

    // What this instance can execute, including configured types.
    Route::get('/steps/types', [StepTypeController::class, 'index']);

    // Version history: what the workflow was, and going back to it.
    Route::get('/workflows/{workflow}/versions', [WorkflowVersionController::class, 'index']);
    Route::get('/workflows/{workflow}/versions/{from}/diff/{to}', [WorkflowVersionController::class, 'diff']);
    Route::get('/workflows/{workflow}/versions/{version}', [WorkflowVersionController::class, 'show']);
    Route::post('/workflows/{workflow}/versions/{version}/restore', [WorkflowVersionController::class, 'restore'])->middleware('throttle:api-write');
    Route::post('/workflows/import', [WorkflowController::class, 'import'])->middleware('throttle:api-write');

    // Steps (nested under workflows)
    Route::apiResource('workflows.steps', StepController::class);

    // Step Connections (nested under workflows)
    Route::get('/workflows/{workflow}/step-connections', [StepConnectionController::class, 'index']);
    Route::post('/workflows/{workflow}/step-connections', [StepConnectionController::class, 'store']);
    Route::delete('/workflows/{workflow}/step-connections/{stepConnection}', [StepConnectionController::class, 'destroy']);

    // Templates
    Route::get('/templates', [TemplateController::class, 'index']);
    Route::post('/templates/{key}', [TemplateController::class, 'instantiate']);

    // Analytics
    Route::get('/analytics/summary', [AnalyticsController::class, 'summary']);

    // Executions
    Route::get('/workflows/{workflow}/executions', [ExecutionController::class, 'index']);
    Route::get('/executions', [ExecutionController::class, 'all']);
    Route::get('/executions/{execution}/stream', [ExecutionController::class, 'stream']);
    Route::get('/executions/{execution}/audit', [ExecutionController::class, 'audit']);
    Route::get('/executions/{execution}/audit.html', [ExecutionController::class, 'auditHtml']);
    Route::post('/executions/{execution}/audit/share', [ExecutionController::class, 'share'])->middleware('throttle:api-write');
    Route::delete('/executions/{execution}/audit/share', [ExecutionController::class, 'revokeShare'])->middleware('throttle:api-write');
    Route::get('/executions/{execution}/compare', [ExecutionController::class, 'compare']);
    Route::get('/executions/{execution}', [ExecutionController::class, 'show']);
    Route::post('/executions/{execution}/cancel', [ExecutionController::class, 'cancel']);
    Route::post('/executions/{execution}/retry', [ExecutionController::class, 'retry'])->middleware('throttle:api-write');
    Route::post('/executions/{execution}/replay', [ExecutionController::class, 'replay'])->middleware('throttle:api-write');
    // Pinning protects a run from the retention purge: it is the only way the
    // promise "this run can be proven later" survives a scheduled DELETE.
    Route::post('/executions/{execution}/pin', [ExecutionController::class, 'pin'])->middleware('throttle:api-write');
    Route::delete('/executions/{execution}/pin', [ExecutionController::class, 'unpin'])->middleware('throttle:api-write');

    // Integrations
    Route::get('/integrations', [IntegrationController::class, 'index']);
    Route::post('/integrations/{type}/connect', [IntegrationController::class, 'connect'])->middleware('role:admin');

    // Schedules
    Route::apiResource('schedules', ScheduleController::class);

    // Queue Monitor
    Route::get('/queue/stats', [QueueMonitorController::class, 'stats']);
    Route::get('/queue/failed', [QueueMonitorController::class, 'failedJobs']);
    Route::post('/queue/failed/{id}/retry', [QueueMonitorController::class, 'retry'])->middleware('role:admin');
    Route::delete('/queue/failed/{id}', [QueueMonitorController::class, 'forget'])->middleware('role:admin');

    // Webhooks (nested under workflows)
    Route::get('/workflows/{workflow}/webhooks', [WebhookTriggerController::class, 'index']);
    Route::post('/workflows/{workflow}/webhooks', [WebhookTriggerController::class, 'store']);
    Route::patch('/webhooks/{webhookTrigger}', [WebhookTriggerController::class, 'update'])->middleware('role:admin');
    Route::post('/webhooks/{webhookTrigger}/regenerate', [WebhookTriggerController::class, 'regenerate'])->middleware('role:admin');
    Route::post('/webhooks/{webhookTrigger}/toggle', [WebhookTriggerController::class, 'toggle'])->middleware('role:admin');
    Route::delete('/webhooks/{webhookTrigger}', [WebhookTriggerController::class, 'destroy'])->middleware('role:admin');

    // Approvals
    Route::get('/approvals', [ApprovalController::class, 'index']);
    Route::get('/approvals/pending', [ApprovalController::class, 'pending']);
    Route::post('/approvals/{approvalRequest}/respond', [ApprovalController::class, 'respond'])->middleware('role:admin');
});
