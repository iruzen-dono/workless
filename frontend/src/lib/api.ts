import type {
  Workflow,
  Step,
  StepConnection,
  Execution,
  Integration,
  Webhook,
  JsonObject,
  AnalyticsSummary,
  CurrentUser,
  ExecutionComparison,
  WorkflowVersionRow,
  WorkflowVersionDetail,
  WorkflowVersionDiff,
  StepTypeInfo,
  AssistantMessage,
  AssistantSettings,
  AssistantSettingsPayload,
  AssistantProbeResult,
} from '@/types';
import { authHeader, clearToken } from './auth';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api';

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  // The bearer header is attached by authHeader() below.

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...authHeader(),
      ...options?.headers,
    },
  });

  // A revoked or expired token must not leave the user staring at empty pages.
  // The login call itself is exempt: it answers 401 for bad credentials.
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    clearToken();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      // A full document load, not a client transition: the in-memory caches
      // (React Query, the Zustand canvas) must not survive a dead session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login');
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(err.message || `API Error: ${res.status}`, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json();
}

// --- Auth ---
export interface AuthUser {
  id: number;
  name: string;
  email: string;
}

export const authApi = {
  login: (email: string, password: string) =>
    request<{ message: string; data: { user: AuthUser; token: string } }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (data: { name: string; email: string; password: string; workspace_name?: string }) =>
    request<{ message: string; data: { user: AuthUser; token: string } }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...data, password_confirmation: data.password }),
    }),

  me: () => request<{ data: CurrentUser }>('/auth/me'),

  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),

  /** Envoie un lien de réinitialisation (la réponse est la même que l'adresse existe ou non). */
  forgotPassword: (email: string) =>
    request<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  /** Consomme le lien de /reset-password : nouveau mot de passe + token. */
  resetPassword: (data: {
    token: string;
    email: string;
    password: string;
    password_confirmation: string;
  }) =>
    request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// --- Workflows ---
/** What `GET /workflows/{id}/export` returns: steps and connections by index,
 *  exactly the payload `import` accepts. Every "Exporter" entry point in the
 *  client downloads this shape. */
export interface WorkflowExport {
  name: string;
  description?: string | null;
  tags?: string[] | null;
  steps: {
    step_type: string;
    config?: JsonObject;
    label?: string;
    position_x?: number;
    position_y?: number;
  }[];
  connections: {
    source_step_index: number;
    target_step_index: number;
    type?: string;
    condition_expression?: unknown;
  }[];
}

export const workflowsApi = {
  list: (params?: Record<string, string>) =>
    request<{ data: Workflow[] }>(`/workflows?${new URLSearchParams(params)}`),

  get: (id: number) =>
    request<{ data: Workflow }>(`/workflows/${id}`),

  // Version history: what the workflow was, and going back to it.
  versions: (id: number) =>
    request<{ data: WorkflowVersionRow[] }>(`/workflows/${id}/versions`),

  version: (id: number, versionId: number) =>
    request<{ data: WorkflowVersionDetail }>(`/workflows/${id}/versions/${versionId}`),

  // What changed between two pinned definitions, field by field.
  versionDiff: (id: number, fromId: number, toId: number) =>
    request<{ data: WorkflowVersionDiff }>(`/workflows/${id}/versions/${fromId}/diff/${toId}`),

  restoreVersion: (id: number, versionId: number) =>
    request<{
      message: string;
      data: { restored_from: number; version: number; version_id: number; steps: number; connections: number };
    }>(`/workflows/${id}/versions/${versionId}/restore`, { method: 'POST' }),

  create: (data: Partial<Workflow>) =>
    request<{ data: Workflow }>('/workflows', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: number, data: Partial<Workflow>) =>
    request<{ data: Workflow; rev?: string }>(`/workflows/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: number) =>
    request<{ message: string }>(`/workflows/${id}`, {
      method: 'DELETE',
    }),

  import: (payload: {
    name: string;
    description?: string | null;
    steps: Partial<Step>[];
    connections?: { source_step_index: number; target_step_index: number; type?: 'success' | 'error' }[];
  }) =>
    request<{ message: string; data: Workflow }>('/workflows/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  export: (id: number) => request<{ data: WorkflowExport }>(`/workflows/${id}/export`),

  deploy: (id: number) =>
    request<{ data: Workflow }>(`/workflows/${id}/deploy`, {
      method: 'POST',
    }),

  execute: (id: number) =>
    request<{ data: Execution }>(`/workflows/${id}/execute`, {
      method: 'POST',
    }),

  clone: (id: number) =>
    request<{ data: Workflow }>(`/workflows/${id}/clone`, {
      method: 'POST',
    }),
};

// --- Steps ---
// --- Step connections ---
export const connectionsApi = {
  list: (workflowId: number) =>
    request<{ data: StepConnection[] }>(`/workflows/${workflowId}/step-connections`),

  create: (
    workflowId: number,
    data: { source_step_id: number; target_step_id: number; type?: 'success' | 'error' }
  ) =>
    request<{ data: StepConnection }>(`/workflows/${workflowId}/step-connections`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  remove: (workflowId: number, connectionId: number) =>
    request<{ message: string }>(`/workflows/${workflowId}/step-connections/${connectionId}`, {
      method: 'DELETE',
    }),
};

export const stepsApi = {
  list: (workflowId: number) =>
    request<{ data: Step[] }>(`/workflows/${workflowId}/steps`),

  create: (workflowId: number, data: Partial<Step> & { rev?: string }) =>
    request<{ data: Step; rev?: string }>(`/workflows/${workflowId}/steps`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (workflowId: number, stepId: number, data: Partial<Step> & { rev?: string }) =>
    request<{ data: Step; rev?: string }>(`/workflows/${workflowId}/steps/${stepId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (workflowId: number, stepId: number) =>
    request<{ message: string }>(`/workflows/${workflowId}/steps/${stepId}`, {
      method: 'DELETE',
    }),
};

// --- Templates ---
export interface WorkflowTemplateSummary {
  key: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  steps: number;
}

/** The Assistant: the agent, with this workspace in front of it. */
export const assistantApi = {
  list: () =>
    request<{ data: AssistantMessage[]; meta: { enabled: boolean; count: number; usage: { tokens_in: number; tokens_out: number; measured: number } } }>(
      '/assistant/messages'
    ),
  send: (content: string) =>
    request<{ data: AssistantMessage[] }>('/assistant/messages', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  /**
   * The same question, read as it is written.
   *
   * `delta` frames carry the provider's chunks while the model writes; `done`
   * carries the stored exchange last — exactly the body the plain POST returns.
   * An agent transport cannot stream: the deltas simply never come.
   */
  stream: (
    content: string,
    handlers: {
      onDelta?: (text: string) => void;
      onDone?: (messages: AssistantMessage[]) => void;
      onError?: (message: string) => void;
    }
  ): (() => void) => {
    const controller = new AbortController();

    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/assistant/messages/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...authHeader() },
          body: JSON.stringify({ content }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          // 503 (disabled), 429 (rate limit), 422 (validation) arrive as JSON.
          const payload = (await res.json().catch(() => null)) as { message?: string } | null;
          handlers.onError?.(payload?.message ?? `API Error: ${res.status}`);
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            const eventLine = lines.find((line) => line.startsWith('event:'));
            const dataLine = lines.find((line) => line.startsWith('data:'));
            if (!dataLine) continue;

            const event = eventLine?.slice(6).trim() ?? 'message';

            try {
              const parsed = JSON.parse(dataLine.slice(5).trim()) as {
                text?: string;
                data?: AssistantMessage[];
                message?: string;
              };

              if (event === 'delta' && typeof parsed.text === 'string') handlers.onDelta?.(parsed.text);
              if (event === 'done' && Array.isArray(parsed.data)) handlers.onDone?.(parsed.data);
              if (event === 'error') handlers.onError?.(parsed.message ?? 'The Assistant failed.');
            } catch {
              // A frame split across chunks; the next read completes it.
            }
          }
        }
      } catch (e) {
        if ((e as Error).name !== 'AbortError') handlers.onError?.((e as Error).message);
      }
    })();

    return () => controller.abort();
  },
  clear: () =>
    request<{ message: string; deleted: number }>('/assistant/messages', { method: 'DELETE' }),
  /** How this workspace powers the Assistant (keys are never returned). */
  settings: () => request<{ data: AssistantSettings }>('/assistant/settings'),
  saveSettings: (payload: AssistantSettingsPayload) =>
    request<{ message: string; data: AssistantSettings }>('/assistant/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  /** Try the engine the form describes, without saving it. */
  testSettings: (payload: AssistantSettingsPayload) =>
    request<{ data: AssistantProbeResult }>('/assistant/settings/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resetSettings: () =>
    request<{ message: string }>('/assistant/settings', { method: 'DELETE' }),
};

/** What this instance can execute, including runners from configuration. */
export const stepTypesApi = {
  list: () => request<{ data: StepTypeInfo[]; meta: { count: number; custom: number; datasets?: string[] } }>('/steps/types'),
};

export const templatesApi = {
  list: () => request<{ data: WorkflowTemplateSummary[] }>('/templates'),

  instantiate: (key: string) =>
    request<{ message: string; data: Workflow; rev: string }>(`/templates/${key}`, {
      method: 'POST',
    }),
};

// --- Executions ---
export const analyticsApi = {
  summary: (days = 14) => request<{ data: AnalyticsSummary }>(`/analytics/summary?days=${days}`),
};

export const executionsApi = {
  all: (params?: Record<string, string>) =>
    request<{ data: Execution[]; total: number; current_page: number; last_page: number }>(
      `/executions?${new URLSearchParams(params)}`
    ),

  list: (workflowId: number) =>
    request<{ data: Execution[] }>(`/workflows/${workflowId}/executions`),

  get: (id: number) =>
    request<{ data: Execution }>(`/executions/${id}`),

  cancel: (id: number) =>
    request<{ data: Execution }>(`/executions/${id}/cancel`, {
      method: 'POST',
    }),

  retry: (id: number) =>
    request<{ message: string; data: Execution; resumed_from_step_id?: number | null }>(
      `/executions/${id}/retry`,
      { method: 'POST' }
    ),

  // Run this execution again with the definition it used, not the current graph.
  replay: (id: number) =>
    request<{ message: string; data: Execution; replayed_from: number }>(
      `/executions/${id}/replay`,
      { method: 'POST' }
    ),

  // Keep this run past the retention window, or let retention take it again.
  pin: (id: number, note?: string) =>
    request<{ message: string; data: Execution }>(`/executions/${id}/pin`, {
      method: 'POST',
      body: JSON.stringify(note ? { note } : {}),
    }),

  unpin: (id: number) =>
    request<{ message: string; data: Execution }>(`/executions/${id}/pin`, {
      method: 'DELETE',
    }),

  // Two runs side by side: status, attempts, duration per step, and the first
  // place they stopped agreeing.
  compare: (id: number, withId?: number) =>
    request<{ data: ExecutionComparison }>(
      `/executions/${id}/compare${withId ? `?with=${withId}` : ''}`
    ),

  // The audit pack is served as a download, so it is fetched as a blob instead
  // of going through request(), which always parses JSON.
  audit: async (id: number): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/executions/${id}/audit`, {
      headers: { Accept: 'application/json', ...authHeader() },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new ApiError(err.message || `API Error: ${res.status}`, res.status);
    }

    return res.blob();
  },

  // The audit pack as a self-contained HTML document: open it, print it, send
  // it. Fetched as a blob because a new tab cannot carry the bearer token.
  auditDocument: async (id: number): Promise<Blob> => {
    const res = await fetch(`${API_BASE}/executions/${id}/audit.html`, {
      headers: { Accept: 'text/html', ...authHeader() },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new ApiError(err.message || `API Error: ${res.status}`, res.status);
    }

    return res.blob();
  },

  // A signed link to the same document, for someone without an account. The
  // secret rides in the URL, so revoking (below) kills every link at once.
  shareAudit: (id: number) =>
    request<{ data: { url: string; expires_at: string; days: number } }>(
      `/executions/${id}/audit/share`,
      { method: 'POST' }
    ),

  revokeAudit: (id: number) =>
    request<{ message: string }>(`/executions/${id}/audit/share`, { method: 'DELETE' }),

  // Server-sent events for one execution. Returns a stop function: the caller
  // closes the stream once the run reached a terminal status.
  stream: (
    id: number,
    onSnapshot: (execution: Execution) => void,
    onEnd?: () => void
  ): (() => void) => {
    const controller = new AbortController();

    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/executions/${id}/stream`, {
          headers: { Accept: 'text/event-stream', ...authHeader() },
          signal: controller.signal,
        });

        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame.split('\n').find((candidate) => candidate.startsWith('data:'));
            if (!line) continue;

            try {
              const parsed = JSON.parse(line.slice(5).trim()) as { data?: Execution };
              if (parsed?.data) onSnapshot(parsed.data);
            } catch {
              // A frame split across chunks; the next read completes it.
            }
          }
        }
      } catch {
        // Aborted by the caller or the network dropped: the page keeps the last
        // snapshot it received.
      } finally {
        onEnd?.();
      }
    })();

    return () => controller.abort();
  },

};

// --- Integrations ---
export const integrationsApi = {
  list: () =>
    request<{ data: Integration[] }>('/integrations'),

  // The endpoint validates a single `config` array; posting the fields flat
  // used to fail every connect with a 422.
  connect: (type: string, config: Record<string, string>) =>
    request<{ data: Integration }>(`/integrations/${type}/connect`, {
      method: 'POST',
      body: JSON.stringify({ config }),
    }),
};

// --- Webhooks ---
export const webhooksApi = {
  list: (workflowId: number) =>
    request<{ data: Webhook[] }>(`/workflows/${workflowId}/webhooks`),

  create: (workflowId: number, stepId: number) =>
    request<{ data: Webhook }>(`/workflows/${workflowId}/webhooks`, {
      method: 'POST',
      body: JSON.stringify({ step_id: stepId }),
    }),

  regenerate: (id: number) =>
    request<{ data: Webhook }>(`/webhooks/${id}/regenerate`, {
      method: 'POST',
    }),

  toggle: (id: number) =>
    request<{ data: Webhook }>(`/webhooks/${id}/toggle`, {
      method: 'POST',
    }),

  // Protect the endpoint with an HMAC secret (the server returns it once), or
  // pass null to go back to a URL-only webhook.
  setSecret: (id: number, secret: string | null) =>
    request<{ message: string; data: Webhook }>(`/webhooks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ secret }),
    }),

  delete: (id: number) =>
    request<{ message: string }>(`/webhooks/${id}`, {
      method: 'DELETE',
    }),
};

// --- Queue Monitor ---
export interface QueueStats {
  queues: {
    high: { pending: number; delayed: number; reserved: number; total: number };
    default: { pending: number; delayed: number; reserved: number; total: number };
    low: { pending: number; delayed: number; reserved: number; total: number };
  };
  failed_jobs: number;
  /** True when the backlog has more rows than one request reads (#157). */
  failed_truncated?: boolean;
  active_workers: number;
  total_queued: number;
}

export interface FailedJob {
  id: number;
  queue: string;
  payload: JsonObject;
  failed_at: string;
  error_message?: string;
}

export interface PaginatedFailedJobs {
  data: FailedJob[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    /** True when `failed_jobs` holds more rows than the window one request reads. */
    truncated?: boolean;
  };
}

export const queueApi = {
  stats: () =>
    request<{ data: QueueStats }>('/queue/stats'),

  failed: (page = 1, perPage = 10) =>
    request<PaginatedFailedJobs>(`/queue/failed?page=${page}&per_page=${perPage}`),

  retry: (id: number) =>
    request<{ message: string }>(`/queue/failed/${id}/retry`, {
      method: 'POST',
    }),

  forget: (id: number) =>
    request<{ message: string }>(`/queue/failed/${id}`, {
      method: 'DELETE',
    }),

  retryAll: () =>
    request<{ message: string }>('/queue/failed/retry-all', {
      method: 'POST',
    }),

  forgetAll: () =>
    request<{ message: string }>('/queue/failed/forget-all', {
      method: 'POST',
    }),
};

// --- Approvals ---
/**
 * One approval request. `workflow_id`, `workflow_name`, `step_label`,
 * `requested_at`, `responded_by` and `note` are appended server-side by the
 * ApprovalRequest model over `execution.workflow_id`, `step.label`,
 * `created_at`, the approver's name and `response_note` (issue #219: the page
 * used to read those names off a payload that never carried them).
 */
export interface Approval {
  id: number;
  execution_id: number;
  workflow_id: number | null;
  workflow_name?: string | null;
  step_id: number;
  step_label?: string | null;
  message?: string;
  input_snapshot?: JsonObject;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';
  requested_at: string;
  responded_at?: string | null;
  expires_at?: string | null;
  responded_by?: string | null;
  note?: string | null;
}

export interface PaginatedApprovals {
  data: Approval[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
}

export const approvalsApi = {
  list: (page = 1) =>
    request<PaginatedApprovals>(`/approvals?page=${page}`),

  pending: () =>
    request<{ data: Approval[] }>('/approvals/pending'),

  respond: (id: number, decision: 'approved' | 'rejected', note?: string) =>
    request<{ data: Approval }>(`/approvals/${id}/respond`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),
};

// --- API keys ---
export interface ApiKeyRow {
  id: number;
  name: string;
  /** Per-key ceiling, or null for the instance default. */
  rate_limit: number | null;
  /** The number actually enforced: the column, or `WORKLESS_RATE_API`. */
  quota: number;
  /** Last request that presented this key; null for a key never used. */
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export const apiKeysApi = {
  list: () => request<{ data: ApiKeyRow[] }>('/keys'),

  create: (payload: { name: string; expires_at?: string | null; rate_limit?: number | null }) =>
    request<{ message: string; data: ApiKeyRow & { key: string } }>('/keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  revoke: (id: number) =>
    request<{ message: string }>(`/keys/${id}`, { method: 'DELETE' }),

  /** Same name, ceiling and expiry; the old key stops working in the same breath. */
  rotate: (id: number) =>
    request<{ message: string; data: ApiKeyRow & { key: string; rotated_from: number } }>(
      `/keys/${id}/rotate`,
      { method: 'POST' },
    ),
};

/* ---------- Membres & espaces ---------- */

export interface MemberRow {
  id: number;
  user_id: number;
  name: string | null;
  email: string | null;
  role: "admin" | "member";
  joined_at: string | null;
}

/** One membership: the workspace, my role there, and whether I am in it now. */
export interface WorkspaceRow {
  id: number;
  name: string;
  slug: string;
  role: "admin" | "member";
  current: boolean;
}

export const membersApi = {
  list: () => request<{ data: MemberRow[] }>('/members'),

  /** Admins only: the address must belong to an account that already exists. */
  add: (payload: { email: string; role: "admin" | "member" }) =>
    request<{ message: string; data: MemberRow }>('/members', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setRole: (id: number, role: "admin" | "member") =>
    request<{ message: string; data: MemberRow }>(`/members/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  remove: (id: number) => request<void>(`/members/${id}`, { method: 'DELETE' }),
};

export const workspacesApi = {
  list: () => request<{ data: WorkspaceRow[] }>('/workspaces'),

  /** Admin only in that workspace: the name invitations and the rail show. */
  rename: (id: number, name: string) =>
    request<{ message: string; data: { id: number; name: string; slug: string } }>(
      `/workspaces/${id}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
    ),

  /** Writes users.current_workspace_id: every following request follows it. */
  switch: (id: number) =>
    request<{ message: string; data: { id: number; name: string; slug: string } }>(
      `/workspaces/${id}/switch`,
      { method: 'POST' },
    ),
};

/* ---------- Invitations ---------- */

export interface InvitationRow {
  id: number;
  email: string;
  role: "admin" | "member";
  expires_at: string;
  expired: boolean;
  created_at: string | null;
}

/** The public view of an invitation link — no session needed. */
export interface PublicInvitation {
  email: string;
  role: "admin" | "member";
  workspace: { name: string | null };
  expires_at: string;
  accepted: boolean;
  valid: boolean;
}

export const invitationsApi = {
  list: () => request<{ data: InvitationRow[] }>('/invitations'),

  /** Returns the link once: the token is stored hashed and never shown again. */
  create: (payload: { email: string; role: "admin" | "member" }) =>
    request<{ message: string; data: InvitationRow & { url: string } }>('/invitations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  revoke: (id: number) => request<void>(`/invitations/${id}`, { method: 'DELETE' }),

  show: (token: string) => request<{ data: PublicInvitation }>(`/invitations/${token}`),

  accept: (token: string) =>
    request<{ message: string; data: { id: number; name: string; slug: string } }>(
      `/invitations/${token}/accept`,
      { method: 'POST' }
    ),
};
