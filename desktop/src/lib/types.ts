// Workless — TypeScript types

/**
 * Arbitrary structured payload coming from the API (step config, condition
 * expressions, log/execution data). `unknown` forces callers to narrow before
 * using a value, unlike `any` which silently disables type checking.
 */
export type JsonObject = Record<string, unknown>;

export interface Workspace {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface Workflow {
  id: number;
  workspace_id: number;
  name: string;
  description: string | null;
  status: 'draft' | 'active' | 'paused' | 'archived';
  tags: string[] | null;
  max_concurrent?: number | null;
  /** Where a failed run announces itself; null means silence. */
  failure_webhook_url?: string | null;
  failure_webhook_format?: 'generic' | 'slack' | 'discord';
  /** N failures inside the window → one `workflow.failure_threshold` event. */
  failure_threshold_count?: number | null;
  failure_threshold_minutes?: number | null;
  failure_threshold_alerted_at?: string | null;
  created_at: string;
  updated_at: string;
  /** Content revision returned by GET /workflows/{id}; send it back on writes. */
  rev?: string;
}

export type StepType =
  | 'trigger'
  | 'webhook'
  | 'schedule'
  | 'action'
  | 'condition'
  | 'delay'
  | 'loop'
  | 'transform'
  | 'http_request'
  | 'email'
  | 'email_send'
  | 'discord_message'
  | 'slack_message'
  | 'telegram_message'
  | 'error_handler'
  | 'approval'
  | 'code'
  | 'ai'
  | 'database_query'
  | 'sub_workflow'
  | 'file_upload';

export interface Step {
  id: number;
  workflow_id: number;
  step_type: StepType;
  config: JsonObject;
  position_x: number | null;
  position_y: number | null;
  label: string | null;
  created_at: string;
  updated_at: string;
}

export interface StepConnection {
  id: number;
  workflow_id: number;
  source_step_id: number;
  target_step_id: number;
  type: 'success' | 'error';
  source_port: string | null;
  target_port: string | null;
  condition_expression: JsonObject | null;
  created_at: string;
}

/** One row of a workflow's version history. */
export interface WorkflowVersionRow {
  id: number;
  version_number: number;
  created_at: string | null;
  steps: number;
  connections: number;
  executions_count: number;
  /** True when the live graph still matches this snapshot. */
  is_current: boolean;
}

/** One field of a step that moved between two pinned definitions. */
export interface WorkflowDiffFieldChange {
  from: unknown;
  to: unknown;
}

export interface WorkflowDiffStepHead {
  id: number;
  label: string | null;
  step_type: string | null;
}

export interface WorkflowDiffStepChange {
  id: number;
  label: string | null;
  fields: Record<string, WorkflowDiffFieldChange | Record<string, WorkflowDiffFieldChange>>;
}

export interface WorkflowDiffConnection {
  from_step_id: number;
  to_step_id: number;
}

export interface WorkflowVersionDiff {
  from: { id: number; version_number: number; created_at: string | null };
  to: { id: number; version_number: number; created_at: string | null };
  steps: {
    added: WorkflowDiffStepHead[];
    removed: WorkflowDiffStepHead[];
    changed: WorkflowDiffStepChange[];
  };
  connections: {
    added: WorkflowDiffConnection[];
    removed: WorkflowDiffConnection[];
  };
  summary: {
    steps_added: number;
    steps_removed: number;
    steps_changed: number;
    connections_added: number;
    connections_removed: number;
  };
}

export interface WorkflowVersionDetail {
  id: number;
  version_number: number;
  created_at: string | null;
  definition: {
    steps: Array<Record<string, unknown>>;
    connections: Array<Record<string, unknown>>;
  };
}

export interface Execution {
  id: number;
  workflow_id: number;
  workflow?: { id: number; name: string };
  workflow_version_id: number | null;
  triggered_by: 'manual' | 'webhook' | 'schedule';
  status: 'pending' | 'running' | 'paused' | 'completed' | 'completed_with_errors' | 'failed' | 'cancelled';
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  error_message: string | null;
  created_at: string;
  /** True while a signed share link exists for this run (the secret is hidden). */
  share_active?: boolean;
  /**
   * Set when someone pinned the run: retention no longer purges it, which is the
   * only way "this run can be proven later" survives the scheduled delete.
   */
  pinned_at?: string | null;
  pin_note?: string | null;
  /** Present on `GET /executions/{id}` responses. */
  step_results?: ExecutionStepResult[];
  logs?: ExecutionLog[];
}

/** One side of a comparison: what a step did in that run. */
export interface ComparisonSide {
  status: string | null;
  attempts: number | null;
  duration_ms: number | null;
  error_message: string | null;
}

export interface ComparisonPayload {
  json: string | null;
  truncated: boolean;
}

export interface ComparisonFieldChange {
  /** `user.name`, `items[0].id` — the leaf that moved, not its parent. */
  path: string;
  kind: "changed" | "added" | "removed";
  /** Both already rendered as one capped scalar by the engine; null = absent. */
  left: string | null;
  right: string | null;
}

export interface ComparisonPayloadPair {
  left: ComparisonPayload;
  right: ComparisonPayload;
  /** Present with the payload: what moved, field by field. */
  changes?: {
    items: ComparisonFieldChange[];
    truncated: boolean;
  };
}

export interface ComparisonStep {
  step_id: number;
  label: string | null;
  step_type: string | null;
  left: ComparisonSide;
  right: ComparisonSide;
  same_input: boolean;
  same_output: boolean;
  /** Present only when the two sides differ — `same_*` says it, this says how. */
  input: ComparisonPayloadPair | null;
  output: ComparisonPayloadPair | null;
}

export interface ComparisonSummary {
  id: number;
  workflow_id: number;
  status: string;
  triggered_by: string | null;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  error_message: string | null;
  workflow_version_id: number | null;
  version_number: number | null;
}

export interface ExecutionComparison {
  left: ComparisonSummary;
  right: ComparisonSummary;
  /** False when the workflow was edited between the two runs. */
  same_definition: boolean;
  first_divergence: {
    step_id: number;
    label: string | null;
    left_status: string | null;
    right_status: string | null;
  } | null;
  steps: ComparisonStep[];
}

export interface ExecutionLog {
  id: number;
  execution_id: number;
  step_id: number | null;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  data: JsonObject | null;
  created_at: string;
}

export interface ExecutionStepResult {
  id: number;
  execution_id: number;
  step_id: number;
  status: 'pending' | 'running' | 'completed' | 'skipped' | 'failed';
  input_data: JsonObject | null;
  output_data: JsonObject | null;
  started_at: string | null;
  completed_at: string | null;
  attempt_number: number;
  /** How many times this step ran in the execution (loop bodies run once per pass). */
  pass?: number;
  error_message: string | null;
  step?: Step;
}

export interface Integration {
  id: number;
  workspace_id: number;
  type: string;
  created_at: string;
}

export interface WorkflowDefinition {
  version: number;
  steps: StepDefinition[];
  connections: ConnectionDefinition[];
}

export interface StepDefinition {
  id: string;
  type: StepType;
  label: string;
  config: JsonObject;
  position?: { x: number; y: number };
}

export interface ConnectionDefinition {
  from: string;
  to: string;
  condition?: JsonObject;
}

export interface Webhook {
  id: number;
  workflow_id: number;
  step_id: number;
  token: string;
  is_active: boolean;
  signature_enabled?: boolean;
  secret?: string;
  created_at: string;
  updated_at: string;
}

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  /** Role in the active workspace: `admin` may archive, connect credentials, rotate webhooks. */
  role: 'admin' | 'member' | null;
  workspace?: { id: number; name: string; slug: string } | null;
}

export interface AnalyticsSummary {
  window_days: number;
  totals: {
    workflows: number;
    active_workflows: number;
    executions: number;
    succeeded: number;
    failed: number;
    running: number;
    success_rate: number | null;
    avg_duration_ms: number | null;
    median_duration_ms: number | null;
  };
  by_status: Record<string, number>;
  daily: { date: string; succeeded: number; failed: number; total: number }[];
  workflows: {
    id: number;
    name: string;
    executions: number;
    succeeded: number;
    success_rate: number | null;
    avg_duration_ms: number | null;
  }[];
}

/**
 * A step type the instance can execute.
 *
 * `built_in` is false for a runner registered in `config/workless.php`; `fields`
 * is what its author declared through `DescribesConfig`, empty when the runner
 * says nothing and the node is edited as raw JSON.
 */
export type StepTypeField = {
  key: string;
  label: string;
  type: "text" | "number" | "textarea" | "password" | "select";
  required: boolean;
  default?: string | number | boolean | null;
  placeholder?: string;
  help?: string;
  options?: { value: string; label: string }[];
};

export type StepTypeInfo = {
  type: string;
  built_in: boolean;
  fields: StepTypeField[];
};

/**
 * One turn of the Assistant conversation.
 *
 * `role: "action"` is not something the agent said: it is what Workless did
 * after reading the action block, with its real outcome in `data`.
 */
export type AssistantMessage = {
  id: number;
  role: "user" | "assistant" | "action";
  content: string;
  data: {
    action?: string;
    ok?: boolean;
    error?: string;
    workflow_id?: number;
    workflow_name?: string;
    execution_id?: number;
    status?: string;
    params?: Record<string, unknown>;
  } | null;
  transport: string | null;
  duration_ms: number | null;
  error: string | null;
  /** Tokens the provider billed for this answer; null when the transport reports none. */
  tokens_in: number | null;
  tokens_out: number | null;
  created_at: string;
};

/** How a workspace powers its Assistant: the instance env, an agent, or a key. */
export type AssistantBackend = "env" | "agent" | "api";

export type AssistantSettings = {
  backend: AssistantBackend;
  agent: {
    kind: "hermes" | "claude_code" | "http";
    binary: string;
    base_url: string;
    model: string;
    has_api_key: boolean;
  };
  api: {
    provider: "anthropic" | "openai" | "gemini" | "custom";
    model: string;
    base_url: string;
    has_api_key: boolean;
  };
  instance: {
    assistant_enabled: boolean;
    agent_enabled: boolean;
    provider: string;
  };
};

/** A blank api_key keeps the stored one: the API never returns it. */
export type AssistantSettingsPayload = {
  backend: AssistantBackend;
  agent?: { kind: string; binary?: string; base_url?: string; api_key?: string; model?: string };
  api?: { provider: string; api_key?: string; model?: string; base_url?: string };
};

/** The answer of POST /assistant/settings/test: one short prompt, round trip. */
export type AssistantProbeResult = {
  ok: boolean;
  latency_ms: number;
  transport?: string;
  reply?: string;
  error?: string;
};
