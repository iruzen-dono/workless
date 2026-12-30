"use client";

import { useCallback, useRef, useState, useEffect, useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeTypes,
  ReactFlowInstance,
  PanOnScrollMode,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "dagre";
import { Button } from "@/components/ui/button";
import { FailureAlertButton } from "@/components/workflow/FailureAlertButton";
import { QueryError } from "@/components/ui/query-error";
import { toast } from "sonner";
import { announceExecution, executionHref } from "@/lib/execution-toast";
import { formatDuration } from "@/lib/format";
import { nodeInk } from "@/lib/node-ink";
import { isPaletteActivation } from "@/lib/palette-activation";
import {
  Play,
  Save,
  ArrowLeft,
  History,
  Zap,
  GitBranch,
  Clock,
  Globe,
  Mail,
  Code,
  Code2,
  ShieldAlert,
  Undo2,
  Redo2,
  Copy,
  ClipboardPaste,
  Maximize,
  Map,
  FileDown,
  LayoutGrid,
  Link as LinkIcon,
  RotateCcw,
  UserCheck,
  Sparkles,
  Image as ImageIcon,
  MessageSquare,
  MessageCircle,
  Database,
  Layers,
  Upload,
  Puzzle,
  Bot,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { workflowsApi, stepsApi, connectionsApi, executionsApi, stepTypesApi, ApiError } from "@/lib/api";
import { useWorkflowStore, type ExecutionStatus } from "@/store/workflowStore";
import type { StepType } from "@/types";
import StepConfigPanel from "@/components/workflow/StepConfigPanel";
import DataFlowEdge from "@/components/workflow/edges/DataFlowEdge";

// Custom node imports
import TriggerNode from "@/components/workflow/nodes/TriggerNode";
import ScheduleNode from "@/components/workflow/nodes/ScheduleNode";
import ActionNode from "@/components/workflow/nodes/ActionNode";
import ConditionNode from "@/components/workflow/nodes/ConditionNode";
import DelayNode from "@/components/workflow/nodes/DelayNode";
import HttpRequestNode from "@/components/workflow/nodes/HttpRequestNode";
import EmailNode from "@/components/workflow/nodes/EmailNode";
import TransformNode from "@/components/workflow/nodes/TransformNode";
import ErrorHandlerNode from "@/components/workflow/nodes/ErrorHandlerNode";
import CodeNode from "@/components/workflow/nodes/CodeNode";
import WebhookNode from "@/components/workflow/nodes/WebhookNode";
import ApprovalNode from "@/components/workflow/nodes/ApprovalNode";
import AiNode from "@/components/workflow/nodes/AiNode";
import GenericStepNode from "@/components/workflow/nodes/GenericStepNode";

const nodeTypes = {
  trigger: TriggerNode,
  webhook: WebhookNode,
  schedule: ScheduleNode,
  action: ActionNode,
  condition: ConditionNode,
  delay: DelayNode,
  http_request: HttpRequestNode,
  email: EmailNode,
  transform: TransformNode,
  error_handler: ErrorHandlerNode,
  code: CodeNode,
  loop: ActionNode,
  approval: ApprovalNode,
  ai: AiNode,
  agent: ActionNode,
  email_send: EmailNode,
  // Messaging and data steps share the generic action card: they differ in
  // config, not in topology.
  slack_message: ActionNode,
  discord_message: ActionNode,
  telegram_message: ActionNode,
  database_query: ActionNode,
  mail_list: ActionNode,
  mail_fetch: ActionNode,
  sub_workflow: ActionNode,
  file_upload: ActionNode,
};

const edgeTypes = {
  dataflow: DataFlowEdge,
};

interface PaletteItem {
  type: string;
  label: string;
  category: "trigger" | "action";
  icon: React.ReactNode;
}

const paletteItems: PaletteItem[] = [
  { type: "trigger", label: "Webhook (Trigger)", category: "trigger", icon: <Zap className="h-3.5 w-3.5" /> },
  { type: "webhook", label: "Webhook", category: "trigger", icon: <LinkIcon className="h-3.5 w-3.5" /> },
  { type: "schedule", label: "Schedule", category: "trigger", icon: <Clock className="h-3.5 w-3.5" /> },
  { type: "http_request", label: "HTTP Request", category: "action", icon: <Globe className="h-3.5 w-3.5" /> },
  { type: "condition", label: "Condition", category: "action", icon: <GitBranch className="h-3.5 w-3.5" /> },
  { type: "delay", label: "Delay", category: "action", icon: <Clock className="h-3.5 w-3.5" /> },
  { type: "email", label: "Email", category: "action", icon: <Mail className="h-3.5 w-3.5" /> },
  { type: "action", label: "Action", category: "action", icon: <Code className="h-3.5 w-3.5" /> },
  { type: "transform", label: "Transform", category: "action", icon: <Code className="h-3.5 w-3.5" /> },
  { type: "code", label: "Code", category: "action", icon: <Code2 className="h-3.5 w-3.5" /> },
  { type: "error_handler", label: "Error Handler", category: "action", icon: <ShieldAlert className="h-3.5 w-3.5" /> },
  { type: "loop", label: "Loop", category: "action", icon: <RotateCcw className="h-3.5 w-3.5" /> },
  { type: "approval", label: "Approval", category: "action", icon: <UserCheck className="h-3.5 w-3.5" /> },
  { type: "ai", label: "AI", category: "action", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { type: "image", label: "Image", category: "action", icon: <ImageIcon className="h-3.5 w-3.5" /> },
  { type: "slack_message", label: "Slack", category: "action", icon: <MessageSquare className="h-3.5 w-3.5" /> },
  { type: "discord_message", label: "Discord", category: "action", icon: <MessageSquare className="h-3.5 w-3.5" /> },
  { type: "telegram_message", label: "Telegram", category: "action", icon: <MessageSquare className="h-3.5 w-3.5" /> },
  { type: "whatsapp_message", label: "WhatsApp", category: "action", icon: <MessageCircle className="h-3.5 w-3.5" /> },
  { type: "database_query", label: "SQL (lecture)", category: "action", icon: <Database className="h-3.5 w-3.5" /> },
  { type: "mail_list", label: "Lire la boîte", category: "action", icon: <Mail className="h-3.5 w-3.5" /> },
  { type: "mail_fetch", label: "Lire un message", category: "action", icon: <Mail className="h-3.5 w-3.5" /> },
  { type: "sub_workflow", label: "Sous-workflow", category: "action", icon: <Layers className="h-3.5 w-3.5" /> },
  { type: "file_upload", label: "Écrire un fichier", category: "action", icon: <Upload className="h-3.5 w-3.5" /> },
  { type: "agent", label: "Agent (opt-in)", category: "action", icon: <Bot className="h-3.5 w-3.5" /> },
];

const categoryColors: Record<string, string> = {
  trigger: "border-ok/30 hover:border-ok/60",
  action: "border-signal/30 hover:border-signal/60",
};

const categoryDotColors: Record<string, string> = {
  trigger: "bg-ok",
  action: "bg-signal",
};

const RUN_STATUS_LABEL: Record<string, string> = {
  completed: "terminé",
  completed_with_errors: "terminé avec erreurs",
  failed: "en échec",
  cancelled: "annulé",
  paused: "en pause",
  pending: "en attente",
  running: "en cours",
};

export default function WorkflowBuilderPage() {
  const params = useParams();
  const router = useRouter();
  const workflowId = Number(params.id);
  const queryClient = useQueryClient();
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  // The last run this tab started, kept after the poll ends so the toolbar can
  // still offer a way into it (#115) — the toast is gone by then.
  const [lastExecutionId, setLastExecutionId] = useState<number | null>(null);
  // Where a pointer press on a palette entry started, to tell a click from a
  // drag the browser never registered (#110).
  const pressOrigin = useRef<{ x: number; y: number } | null>(null);

  const rememberPress = (event: React.PointerEvent<HTMLButtonElement>) => {
    pressOrigin.current = { x: event.clientX, y: event.clientY };
  };
  // Content revision from the last load/save. Sent on every write so a second
  // tab cannot silently overwrite this one.
  const revRef = useRef<string | null>(null);

  const {
    nodes,
    edges,
    selectedNode,
    workflowMeta,
    isDirty,
    isSaving,
    executionStatus,
    executionId,
    historyIndex,
    history,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    removeNode,
    updateNodeConfig,
    updateNodeLabel,
    setSelectedNode: selectNode,
    clearSelection,
    loadWorkflow,
    loadNodes,
    loadEdges,
    setDirty,
    setSaving,
    setExecutionId,
    updateStepExecutionStatus,
    clearExecutionStatus,
    undo,
    redo,
  } = useWorkflowStore();

  const [showConfig, setShowConfig] = useState(false);
  const [clipboard, setClipboard] = useState<Node | null>(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const [edgeDataDialog, setEdgeDataDialog] = useState<{
    open: boolean;
    data?: Record<string, unknown>;
    sourceLabel?: string;
    targetLabel?: string;
  }>({ open: false });

  // A step type can exist on the server without a bespoke card here: runners
  // registered in config/workless.php, or a workflow imported from another
  // instance. React Flow needs an entry in nodeTypes for every type on the
  // canvas, so unknown ones fall back to the generic card. Keyed on the type
  // list, not on `nodes`, so the map stays referentially stable while dragging.
  const customTypesKey = nodes
    .map((node) => node.type)
    .filter((type): type is string => !!type && !(type in nodeTypes))
    .sort()
    .join(",");
  const resolvedNodeTypes = useMemo<NodeTypes>(() => {
    if (!customTypesKey) return nodeTypes;
    const merged: NodeTypes = { ...nodeTypes };
    for (const type of customTypesKey.split(",")) {
      merged[type] = GenericStepNode as unknown as NodeTypes[string];
    }
    return merged;
  }, [customTypesKey]);

  // Derived undo/redo state
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  // Load workflow data
  const { data: workflowData, isLoading: workflowLoading, isError: workflowError, refetch: refetchWorkflow } = useQuery({
    queryKey: ["workflow", workflowId],
    queryFn: () => workflowsApi.get(workflowId),
    enabled: !!workflowId,
  });

  const { data: stepsData } = useQuery({
    queryKey: ["steps", workflowId],
    queryFn: () => stepsApi.list(workflowId),
    enabled: !!workflowId,
  });

  // Step types registered on the server (config/workless.php) are not in the
  // hardcoded palette. Listing them is what makes "registered in configuration"
  // usable: otherwise you can only see such a step, never create one.
  const { data: stepTypesData } = useQuery({
    queryKey: ["step-types"],
    queryFn: () => stepTypesApi.list(),
    staleTime: 60_000,
  });
  const customPaletteItems: PaletteItem[] = (stepTypesData?.data ?? [])
    .filter((entry) => !entry.built_in && !paletteItems.some((item) => item.type === entry.type))
    .map((entry) => ({
      type: entry.type,
      label: entry.type,
      category: "action" as const,
      icon: <Puzzle className="h-3.5 w-3.5" />,
    }));

  // Load connections
  const { data: connectionsData } = useQuery({
    queryKey: ["connections", workflowId],
    queryFn: () => connectionsApi.list(workflowId),
    enabled: !!workflowId,
  });

  // Load workflow meta when data arrives
  useEffect(() => {
    if (workflowData?.data) {
      const wf = workflowData.data;
      loadWorkflow({
        id: wf.id,
        name: wf.name,
        status: wf.status,
        rev: wf.rev,
        max_concurrent: wf.max_concurrent ?? null,
        failure_webhook_url: wf.failure_webhook_url ?? null,
        failure_webhook_format: wf.failure_webhook_format ?? "generic",
        failure_threshold_count: wf.failure_threshold_count ?? null,
        failure_threshold_minutes: wf.failure_threshold_minutes ?? null,
      });
    }
  }, [workflowData, loadWorkflow]);

  // Convert API steps to React Flow nodes
  useEffect(() => {
    if (stepsData?.data && stepsData.data.length > 0) {
      const flowNodes: Node[] = stepsData.data.map((step) => ({
        id: String(step.id),
        type: step.step_type,
        position: {
          x: step.position_x ?? 250,
          y: step.position_y ?? 0,
        },
        data: {
          label: step.label || step.step_type,
          stepType: step.step_type,
          config: step.config || {},
        },
      }));
      loadNodes(flowNodes);
    }
  }, [stepsData, loadNodes]);

  // Convert API connections to React Flow edges
  useEffect(() => {
    if (connectionsData?.data) {
      const flowEdges: Edge[] = connectionsData.data.map((conn) => ({
        id: String(conn.id),
        source: String(conn.source_step_id),
        target: String(conn.target_step_id),
        // A condition's two outputs are its yes/no handles: the false branch is
        // stored as an `error` connection, so the edge must come back on the
        // handle that drew it.
        sourceHandle:
          conn.type === "error"
            ? "error"
            : stepsData?.data.find((step) => step.id === conn.source_step_id)?.step_type === "condition"
              ? "yes"
              : undefined,
        data: { edgeType: conn.type },
      }));
      loadEdges(flowEdges);
    }
  }, [connectionsData, stepsData, loadEdges]);

  // Listen for edge context menu events
  useEffect(() => {
    const handleDeleteEdge = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const edgeId = detail.edgeId;
      const { edges: currentEdges } = useWorkflowStore.getState();
      const newEdges = currentEdges.filter((edg) => edg.id !== edgeId);
      useWorkflowStore.getState().setEdges(newEdges);
      toast.success("Connection supprimée");
    };

    const handleViewEdgeData = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const edgeData = detail.data;
      setEdgeDataDialog({
        open: true,
        data: edgeData?.lastOutput || undefined,
        sourceLabel: edgeData?.sourceLabel || detail.edgeId,
        targetLabel: edgeData?.targetLabel || undefined,
      });
    };

    document.addEventListener("workflow:delete-edge", handleDeleteEdge);
    document.addEventListener("workflow:view-edge-data", handleViewEdgeData);
    return () => {
      document.removeEventListener("workflow:delete-edge", handleDeleteEdge);
      document.removeEventListener(
        "workflow:view-edge-data",
        handleViewEdgeData
      );
    };
  }, []);

  // Keep the revision in sync whenever the workflow is (re)loaded.
  useEffect(() => {
    if (workflowMeta?.rev) revRef.current = workflowMeta.rev;
  }, [workflowMeta?.rev]);

  // Save workflow mutation.
  //
  // The canvas is the source of truth for this tab, so saving is a reconcile:
  // new nodes (client-side ids) are created, existing ones updated, deleted
  // ones removed, then the connection set is diffed against the server.
  const saveMutation = useMutation({
    mutationFn: async () => {
      setSaving(true);
      const rev = revRef.current ? { rev: revRef.current } : {};

      const meta = await workflowsApi.update(workflowId, {
        name: workflowMeta?.name || "Workflow",
        max_concurrent: workflowMeta?.max_concurrent ?? null,
        ...rev,
      });
      if (meta.rev) revRef.current = meta.rev;

      const serverSteps = (await stepsApi.list(workflowId)).data;
      const serverStepIds = new Set(serverSteps.map((step) => step.id));
      // `Map` is the lucide icon in this file, so use the global constructor.
      const idMap = new globalThis.Map<string, number>();

      const payloadFor = (node: (typeof nodes)[number]) => ({
        step_type: (node.data?.stepType as StepType | undefined) || "action",
        config: (node.data?.config as Record<string, unknown>) || {},
        label: (node.data?.label as string) || "",
        position_x: Math.round(node.position.x),
        position_y: Math.round(node.position.y),
        ...(revRef.current ? { rev: revRef.current } : {}),
      });

      // 1. Create steps that only exist on the canvas (ids like node_1712_ab).
      for (const node of nodes) {
        const numericId = Number(node.id);
        if (Number.isFinite(numericId) && serverStepIds.has(numericId)) {
          idMap.set(node.id, numericId);
          continue;
        }

        const created = await stepsApi.create(workflowId, payloadFor(node));
        idMap.set(node.id, created.data.id);
        if (created.rev) revRef.current = created.rev;
      }

      // 2. Update the steps that already existed.
      for (const node of nodes) {
        const stepId = idMap.get(node.id);
        if (stepId === undefined || !serverStepIds.has(stepId)) continue;

        const result = await stepsApi.update(workflowId, stepId, payloadFor(node));
        if (result.rev) revRef.current = result.rev;
      }

      // 3. Delete steps removed from the canvas.
      for (const step of serverSteps) {
        if (![...idMap.values()].includes(step.id)) {
          await stepsApi.delete(workflowId, step.id);
          if (revRef.current) revRef.current = null;
        }
      }

      // 4. Reconcile connections, translating canvas ids to server ids.
      const existing = (await connectionsApi.list(workflowId)).data;
      const desired = edges
        .map((edge) => ({
          source: idMap.get(edge.source) ?? Number(edge.source),
          target: idMap.get(edge.target) ?? Number(edge.target),
          // `no` is what older drafts stored for the false branch; it means
          // the same thing as the handle's current id.
          type: ((edge.data as Record<string, unknown> | undefined)?.edgeType as string) ??
            (edge.sourceHandle === "error" || edge.sourceHandle === "no" ? "error" : "success"),
        }))
        .filter((edge) => Number.isFinite(edge.source) && Number.isFinite(edge.target));

      const sameEdge = (
        a: { source_step_id: number; target_step_id: number; type: string },
        b: { source: number; target: number; type: string }
      ) => a.source_step_id === b.source && a.target_step_id === b.target && a.type === b.type;

      for (const connection of existing) {
        const connectionShape = {
          source_step_id: connection.source_step_id,
          target_step_id: connection.target_step_id,
          type: connection.type ?? "success",
        };
        if (!desired.some((edge) => sameEdge(connectionShape, edge))) {
          await connectionsApi.remove(workflowId, connection.id);
        }
      }

      for (const edge of desired) {
        const alreadySaved = existing.some((connection) =>
          sameEdge(
            {
              source_step_id: connection.source_step_id,
              target_step_id: connection.target_step_id,
              type: connection.type ?? "success",
            },
            edge
          )
        );
        if (!alreadySaved) {
          await connectionsApi.create(workflowId, {
            source_step_id: edge.source,
            target_step_id: edge.target,
            type: edge.type === "error" ? "error" : "success",
          });
        }
      }
    },
    onSuccess: async () => {
      setDirty(false);
      setSaving(false);
      toast.success("Workflow sauvegardé");
      await queryClient.invalidateQueries({ queryKey: ["steps", workflowId] });
      await queryClient.invalidateQueries({ queryKey: ["connections", workflowId] });
      await queryClient.invalidateQueries({ queryKey: ["workflow", workflowId] });
    },
    onError: (err: Error) => {
      setSaving(false);
      if (err instanceof ApiError && err.status === 409) {
        toast.error("Workflow modifié dans un autre onglet — rechargez avant de sauvegarder.");
        return;
      }
      if (err instanceof ApiError && err.status === 422 && /cycle/i.test(err.message)) {
        toast.error("Connexion refusée : elle créerait une boucle dans le workflow.");
        return;
      }
      toast.error("Erreur lors de la sauvegarde: " + err.message);
    },
  });

  // Execute workflow mutation
  const executeMutation = useMutation({
    mutationFn: () => workflowsApi.execute(workflowId),
    onSuccess: (data) => {
      clearExecutionStatus();
      const execId = data.data?.id;
      if (execId) {
        setExecutionId(execId);
        setLastExecutionId(execId);
        announceExecution(router, execId);
      } else {
        toast.success("Workflow exécuté avec succès");
      }
    },
    onError: (err: Error) => {
      toast.error("Erreur d'exécution: " + err.message);
    },
  });

  // Poll execution status
  useEffect(() => {
    if (!executionId) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const response = await executionsApi.get(Number(executionId));
        const exec = response.data;

        // Update step results
        if (exec.step_results) {
          for (const result of exec.step_results) {
            const status: ExecutionStatus =
              result.status === "skipped" ? "completed" : result.status;
            updateStepExecutionStatus(
              result.step_id,
              status,
              result.output_data || undefined,
              result.error_message || undefined
            );
          }
        }

        // Stop polling if execution is done
        if (exec.status === "completed" || exec.status === "failed" || exec.status === "cancelled") {
          // Read the id before clearing it: the notification must open the run
          // it is announcing, and the state is nulled on the next line.
          const finishedId = executionId;
          setExecutionId(null);
          void queryClient.invalidateQueries({ queryKey: ["last-run", workflowId] });

          if (finishedId) {
            announceExecution(router, finishedId, exec.status);
          } else {
            toast.info(`Exécution ${exec.status}`);
          }

          return;
        }
      } catch {
        // Silently handle poll errors
      }

      if (!cancelled) {
        setTimeout(poll, 2000);
      }
    };

    poll();

    return () => {
      cancelled = true;
    };
  }, [executionId, router, setExecutionId, updateStepExecutionStatus, queryClient, workflowId]);

  // Drag & Drop handlers
  const canvasRef = useRef<HTMLDivElement>(null);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData("application/reactflow");
      if (!type || !reactFlowInstance) return;

      // screenToFlowPosition takes screen coordinates and already accounts for
      // the canvas offset — subtracting the wrapper's bounds moved the node.
      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      addNode(type, position);
    },
    [reactFlowInstance, addNode]
  );

  const onDragStart = (event: React.DragEvent, type: string) => {
    event.dataTransfer.setData("application/reactflow", type);
    event.dataTransfer.effectAllowed = "move";
  };

  /**
   * Issue #20: the palette was drag-only, so a keyboard user could not add a step
   * at all. A click (or Enter/Space on the palette button) drops the step in the
   * middle of the canvas, offset a little per node so they do not stack in one
   * pile — the layout button and a drag are still there for placing it precisely.
   */
  const addNodeAtCenter = useCallback(
    (type: string) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!reactFlowInstance || !rect) return;

      const centre = reactFlowInstance.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      const offset = (nodes.length % 4) * 28;

      addNode(type, { x: centre.x + offset, y: centre.y + offset });
    },
    [reactFlowInstance, addNode, nodes.length]
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      selectNode(node);
      setShowConfig(true);
    },
    // `setShowConfig` is a state setter (stable), but React Compiler refuses to
    // preserve a manual memoization whose dependency list it cannot verify —
    // eslint 10 turns that into an error.
    [selectNode, setShowConfig]
  );

  /**
   * A palette entry is both a drag source and a button. When a press moves a few
   * pixels without reaching the browser's drag threshold, it ends as a *click* —
   * and the click path drops the step in the middle of the canvas, which is the
   * "it landed far from where I released it" of #110. A press that moved is a
   * drag that did not start: do nothing rather than add a node somewhere else.
   *
   * Keyboard activation (Enter/Space) is a click with `detail === 0` and no
   * pointer origin, so it is never mistaken for one of those.
   */
  const activatePalette = (event: React.MouseEvent<HTMLButtonElement>, type: string) => {
    const origin = pressOrigin.current;
    pressOrigin.current = null;

    if (!isPaletteActivation(event, origin)) {
      return;
    }

    addNodeAtCenter(type);

    // Adding a step used to drop focus on <body>: React Flow re-renders the
    // canvas, and a keyboard user who had just pressed Enter lost their place.
    const button = event.currentTarget;
    button.focus();
    requestAnimationFrame(() => button.focus());
  };

  const onPaneClick = useCallback(() => {
    clearSelection();
    setShowConfig(false);
  }, [clearSelection, setShowConfig]);

  const handleAutoLayout = useCallback(() => {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: "TB", nodesep: 60, ranksep: 120, marginx: 40, marginy: 40 });

    const currentNodes = useWorkflowStore.getState().nodes;
    const currentEdges = useWorkflowStore.getState().edges;

    if (currentNodes.length === 0) return;

    // Default node dimensions
    const nodeWidth = 220;
    const nodeHeight = 80;

    for (const node of currentNodes) {
      g.setNode(node.id, {
        width: nodeWidth,
        height: nodeHeight,
      });
    }

    for (const edge of currentEdges) {
      g.setEdge(edge.source, edge.target);
    }

    dagre.layout(g);

    const layoutedNodes = currentNodes.map((node) => {
      const pos = g.node(node.id);
      return {
        ...node,
        position: {
          x: pos.x - nodeWidth / 2,
          y: pos.y - nodeHeight / 2,
        },
      };
    });

    useWorkflowStore.getState().setNodes(layoutedNodes);
    toast.success("Auto-layout appliqué");
  }, []);

  const handleZoomToFit = useCallback(() => {
    reactFlowInstance?.fitView({ padding: 0.2, duration: 200 });
  }, [reactFlowInstance]);

  const handleToggleMinimap = useCallback(() => {
    setShowMinimap((prev) => !prev);
  }, []);

  const handleSave = useCallback(() => {
    if (workflowMeta) {
      saveMutation.mutate();
    } else {
      toast.error("Aucun workflow chargé");
    }
  }, [workflowMeta, saveMutation]);

  const handleExecute = () => {
    if (!workflowId) {
      toast.error("Aucun workflow chargé");

      return;
    }

    // A run walks the *saved* graph. Saying so after the fact is useless: the
    // user would see one topology and read the timeline of another (#113).
    if (isDirty) {
      toast.warning("Modifications non enregistrées", {
        description:
          "Lancer maintenant exécuterait la dernière version sauvegardée, pas ce que vous voyez.",
        action: {
          label: "Sauvegarder et lancer",
          onClick: () =>
            saveMutation.mutate(undefined, {
              onSuccess: () => executeMutation.mutate(),
            }),
        },
      });

      return;
    }

    executeMutation.mutate();
  };

  const handleDeleteNode = useCallback(
    (id: string) => {
      removeNode(id);
      toast.success("Step supprimé");
    },
    [removeNode]
  );

  const handleApplyConfig = (id: string, config: Record<string, unknown>) => {
    updateNodeConfig(id, config);
    toast.success("Configuration appliquée");
  };

  const handleLabelChange = (id: string, label: string) => {
    updateNodeLabel(id, label);
  };

  const handleUndo = useCallback(() => {
    undo();
  }, [undo]);

  const handleRedo = useCallback(() => {
    redo();
  }, [redo]);

  // Clipboard state
  const handleCopyNode = useCallback(() => {
    if (selectedNode) {
      setClipboard({ ...selectedNode });
      toast.success("Step copié");
    }
  }, [selectedNode]);

  const handlePasteNode = useCallback(() => {
    if (!clipboard || !reactFlowInstance) return;
    const newPos = {
      x: clipboard.position.x + 50,
      y: clipboard.position.y + 50,
    };
    const stepType = (clipboard.data?.stepType as string) || "action";
    addNode(stepType, newPos, clipboard.data?.label as string);
    toast.success("Step collé");
  }, [clipboard, reactFlowInstance, addNode]);

  const handleExport = async () => {
    try {
      // The API export is the shareable shape — steps and connections by
      // index, exactly what `import` accepts. The canvas dump that used to be
      // assembled here wrote node ids as edges and could not be re-imported.
      const res = await workflowsApi.export(workflowId);
      const blob = new Blob([JSON.stringify(res.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement("a");
      a.href = url;
      a.download = `${(workflowMeta?.name || "workflow").replace(/\s+/g, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Workflow exporté");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erreur lors de l'export");
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger shortcuts when typing in input fields
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        // Allow Escape and Ctrl+S even in inputs
        if (!(e.key === "Escape" || (e.key === "s" && (e.ctrlKey || e.metaKey)))) {
          return;
        }
      }

      // Ctrl+Z / Cmd+Z → Undo
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Ctrl+Y / Cmd+Y or Ctrl+Shift+Z / Cmd+Shift+Z → Redo
      if ((e.ctrlKey || e.metaKey) && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Ctrl+S / Cmd+S → Save
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
        return;
      }

      // Delete / Backspace → Delete selected node
      if (e.key === "Delete" || e.key === "Backspace") {
        // Backspace should not fire when input is focused (already handled above)
        if (selectedNode) {
          e.preventDefault();
          handleDeleteNode(selectedNode.id);
        }
        return;
      }

      // Ctrl+C / Cmd+C → Copy selected node
      if ((e.ctrlKey || e.metaKey) && e.key === "c") {
        if (selectedNode) {
          e.preventDefault();
          handleCopyNode();
        }
        return;
      }

      // Ctrl+V / Cmd+V → Paste node
      if ((e.ctrlKey || e.metaKey) && e.key === "v") {
        if (clipboard) {
          e.preventDefault();
          handlePasteNode();
        }
        return;
      }

      // Ctrl+Shift+L / Cmd+Shift+L → Auto Layout
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "l") {
        e.preventDefault();
        handleAutoLayout();
        return;
      }

      // Ctrl+0 / Cmd+0 → Zoom to Fit
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        handleZoomToFit();
        return;
      }

      // Ctrl+M / Cmd+M → Toggle Minimap
      if ((e.ctrlKey || e.metaKey) && e.key === "m") {
        e.preventDefault();
        handleToggleMinimap();
        return;
      }

      // Escape → Close config panel and clear selection
      if (e.key === "Escape") {
        setShowConfig(false);
        clearSelection();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedNode,
    clipboard,
    handleUndo,
    handleRedo,
    handleAutoLayout,
    handleZoomToFit,
    handleToggleMinimap,
    clearSelection,
    handleSave,
    handleDeleteNode,
    handleCopyNode,
    handlePasteNode,
  ]);

  // Le dernier run: quand rien n'est en cours, le canvas porte sa santé — les
  // nœuds prennent le statut de leur résultat, et un bandeau dit lequel c'est.
  // Ce n'est pas le live (`executionId`), c'est ce qui s'est passé la fois d'avant.
  const { data: lastRun } = useQuery({
    queryKey: ["last-run", workflowId],
    queryFn: async () => {
      const list = await executionsApi.list(workflowId);
      const latest = list.data?.[0];
      if (!latest) return null;
      const detail = await executionsApi.get(latest.id);
      return detail.data;
    },
    enabled: !executionId,
  });

  const lastRunSteps = useMemo(() => {
    const results = lastRun?.step_results;
    if (!results) return null;

    return results.map((result) => ({
      stepId: result.step_id,
      status: (result.status === "skipped" ? "completed" : result.status) as
        | "pending"
        | "running"
        | "completed"
        | "failed",
      durationMs:
        result.started_at && result.completed_at
          ? new Date(result.completed_at).getTime() - new Date(result.started_at).getTime()
          : null,
    }));
  }, [lastRun]);

  const applyLastRun = useWorkflowStore((state) => state.applyLastRun);
  const clearLastRun = useWorkflowStore((state) => state.clearLastRun);

  useEffect(() => {
    if (executionId) return;
    if (lastRunSteps) applyLastRun(lastRunSteps);
    else clearLastRun();
  }, [lastRunSteps, executionId, applyLastRun, clearLastRun]);

  if (workflowLoading) {
    return (
      <div className="flex items-center justify-center h-full bg-ground">
        <div className="text-faint">Chargement du workflow...</div>
      </div>
    );
  }

  // An empty canvas is an invitation to draw over a workflow nobody read (#129).
  if (workflowError) {
    return (
      <div className="flex items-center justify-center h-full bg-ground p-6">
        <QueryError what="Le workflow" onRetry={() => refetchWorkflow()} />
      </div>
    );
  }

  const statusColor: Record<string, string> = {
    draft: "bg-raised text-muted",
    active: "bg-ok/15 text-ok",
    paused: "bg-ochre/10 text-ochre",
    archived: "bg-raised text-faint",
  };

  // Execution overlay data
  const runningSteps = executionStatus.filter((s) => s.status === "running");
  const completedSteps = executionStatus.filter((s) => s.status === "completed");
  const failedSteps = executionStatus.filter((s) => s.status === "failed");
  const isExecuting = !!executionId;

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="flex items-center justify-between border-b border-rule bg-surface px-4 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/workflows"
            aria-label="Retour aux workflows"
            className="text-faint hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-paper"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <div className="flex items-center gap-2">
            {/* The name is the page's heading: before this there was no <h1>
                at all, so a screen reader had nothing to orient on (#20). */}
            <h1 className="sr-only">{workflowMeta?.name || "Workflow"}</h1>
            <input
              value={workflowMeta?.name || "Workflow"}
              aria-label="Nom du workflow"
              onChange={(e) =>
                useWorkflowStore.getState().setWorkflowMeta({ name: e.target.value })
              }
              className="bg-transparent text-paper font-semibold text-lg border-none outline-none focus:ring-0"
            />
            {workflowMeta?.status && (
              <span
                className={`text-xs px-2 py-0.5 ${
                  statusColor[workflowMeta.status] || "bg-raised text-faint"
                }`}
              >
                {workflowMeta.status}
              </span>
            )}
            <span className="flex items-center gap-1 text-xs text-faint">
              max
              <input
                type="number"
                min={1}
                max={100}
                aria-label="Exécutions simultanées maximum (vide = illimité)"
                title="Exécutions simultanées maximum (vide = illimité)"
                value={workflowMeta?.max_concurrent ?? ""}
                onChange={(e) => {
                  const value = e.target.value === "" ? null : Number(e.target.value);
                  useWorkflowStore.getState().setWorkflowMeta({ max_concurrent: value });
                  setDirty(true);
                }}
                className="w-14 border border-rule-strong bg-raised px-1 py-0.5 text-paper"
              />
              /run
            </span>
            {isDirty && (
              <span className="text-xs text-ochre">• Modifications non sauvegardées</span>
            )}
            <Link
              href={`/dashboard/workflows/${workflowId}/history`}
              className="inline-flex items-center gap-1 border border-rule-strong px-2 py-0.5 text-xs text-muted transition-colors hover:bg-raised hover:text-paper"
              title="Historique des versions — restauration sans perte de l'historique"
            >
              <History className="h-3.5 w-3.5" /> Historique
            </Link>
            <FailureAlertButton
              workflowId={workflowId}
              url={workflowMeta?.failure_webhook_url}
              format={workflowMeta?.failure_webhook_format}
              thresholdCount={workflowMeta?.failure_threshold_count}
              thresholdMinutes={workflowMeta?.failure_threshold_minutes}
              onSaved={(saved) => {
                // The alert save bumps the workflow's revision too: hand it
                // back or the next graph save answers 409.
                if (saved.rev) revRef.current = saved.rev;
                useWorkflowStore.getState().setWorkflowMeta({
                  failure_webhook_url: saved.failure_webhook_url ?? null,
                  failure_webhook_format: saved.failure_webhook_format ?? "generic",
                  failure_threshold_count: saved.failure_threshold_count ?? null,
                  failure_threshold_minutes: saved.failure_threshold_minutes ?? null,
                });
              }}
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {/* Undo/Redo buttons */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper disabled:opacity-30"
            onClick={handleUndo}
            disabled={!canUndo}
            title="Annuler (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper disabled:opacity-30"
            onClick={handleRedo}
            disabled={!canRedo}
            title="Refaire (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
          </Button>

          <div className="w-px h-5 bg-rule-strong mx-1" />

          {/* Copy/Paste buttons */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper disabled:opacity-30"
            onClick={handleCopyNode}
            disabled={!selectedNode}
            title="Copier le step (Ctrl+C)"
          >
            <Copy className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper disabled:opacity-30"
            onClick={handlePasteNode}
            disabled={!clipboard}
            title="Coller le step (Ctrl+V)"
          >
            <ClipboardPaste className="h-4 w-4" />
          </Button>

          <div className="w-px h-5 bg-rule-strong mx-1" />

          {/* Auto Layout button */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper"
            onClick={handleAutoLayout}
            title="Auto Layout (Ctrl+Shift+L)"
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>

          {/* Zoom to Fit button */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper"
            onClick={handleZoomToFit}
            title="Zoom to Fit (Ctrl+0)"
          >
            <Maximize className="h-4 w-4" />
          </Button>

          {/* Toggle Minimap button */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper"
            onClick={handleToggleMinimap}
            title={showMinimap ? "Cacher la minimap (Ctrl+M)" : "Afficher la minimap (Ctrl+M)"}
          >
            <Map className={`h-4 w-4 ${showMinimap ? "" : "text-faint"}`} />
          </Button>

          {/* Export button */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-faint hover:text-paper"
            onClick={handleExport}
            title="Exporter le workflow"
          >
            <FileDown className="h-4 w-4" />
          </Button>

          <div className="w-px h-5 bg-rule-strong mx-1" />

          {/* Execution indicator */}
          {isExecuting && (
            <div className="flex items-center gap-1.5 px-2 py-1 bg-ochre/15 border border-ochre/40">
              <span className="w-2 h-2 rounded-md bg-ochre animate-pulse" />
              <span className="text-xs text-ochre font-medium">
                Exécution en cours...
              </span>
            </div>
          )}

          {/* Save button */}
          <Button
            variant="outline"
            size="sm"
            className="border-rule-strong text-paper hover:bg-raised"
            onClick={handleSave}
            disabled={isSaving || !isDirty}
            title="Enregistrer (Ctrl+S)"
          >
            <Save className="h-4 w-4 mr-1" />
            {isSaving ? "Sauvegarde..." : "Sauvegarder"}
          </Button>

          {/* Execute button */}
          <Button
            size="sm"
            className="bg-ok hover:bg-ok text-ground"
            onClick={handleExecute}
            disabled={executeMutation.isPending || isExecuting}
          >
            <Play className="h-4 w-4 mr-1" />
            {executeMutation.isPending || isExecuting ? "Exécution..." : "Exécuter"}
          </Button>

          {/* A way back into the last run once the toast is gone (#115). */}
          {lastExecutionId !== null && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-faint hover:text-paper"
              onClick={() => router.push(executionHref(lastExecutionId))}
              title="Ouvrir la dernière exécution"
            >
              Dernier run
            </Button>
          )}
        </div>
      </div>

      {/* La santé du dernier run — pas le live, le résultat de la fois d'avant. */}
      {!isExecuting && lastRun && (
        <div className="flex items-center gap-3 border-b border-rule bg-surface px-4 py-1.5 text-[11px] text-faint">
          <span className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-md"
              style={{ backgroundColor: nodeInk(lastRun.status) }}
              aria-hidden="true"
            />
            dernier run
          </span>
          <Link href={executionHref(lastRun.id)} className="font-mono text-muted hover:text-paper">
            #{lastRun.id}
          </Link>
          <span>{RUN_STATUS_LABEL[lastRun.status] ?? lastRun.status}</span>
          <span className="font-mono tabular-nums">{formatDuration(lastRun.duration_ms)}</span>
          <span>
            {new Date(lastRun.created_at).toLocaleString("fr-FR", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </span>
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Step palette sidebar */}
        <aside
          className="w-56 border-r border-rule bg-surface p-3 space-y-2 overflow-y-auto shrink-0"
          // axe: a scrollable region must be reachable by keyboard, and two
          // <aside> landmarks with no name are indistinguishable (#20).
          tabIndex={0}
          aria-label="Palette des étapes"
        >
          <p className="text-xs font-medium text-faint uppercase tracking-wider mb-3">
            Steps
          </p>

          {/* Triggers */}
          <div className="space-y-1">
            <p className="text-xs text-faint mb-1">Déclencheurs</p>
            {paletteItems
              .filter((item) => item.category === "trigger")
              .map((item) => (
                <button
                  key={item.type}
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, item.type)}
                  onClick={(event) => activatePalette(event, item.type)}
                  onPointerDown={rememberPress}
                  className={`flex w-full items-center gap-2 rounded-md border bg-surface px-3 py-2 text-sm text-paper cursor-grab hover:bg-raised transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-paper ${categoryColors[item.category]}`}
                >
                  <div
                    className={`h-2 w-2 rounded-md ${categoryDotColors[item.category]}`}
                  />
                  {item.icon}
                  {item.label}
                </button>
              ))}
          </div>

          {/* Actions */}
          <div className="space-y-1 pt-2 border-t border-rule">
            <p className="text-xs text-faint mb-1">Actions</p>
            {paletteItems
              .filter((item) => item.category === "action")
              .map((item) => (
                <button
                  key={item.type}
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, item.type)}
                  onClick={(event) => activatePalette(event, item.type)}
                  onPointerDown={rememberPress}
                  className={`flex w-full items-center gap-2 rounded-md border bg-surface px-3 py-2 text-sm text-paper cursor-grab hover:bg-raised transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-paper ${categoryColors[item.category]}`}
                >
                  <div
                    className={`h-2 w-2 rounded-md ${categoryDotColors[item.category]}`}
                  />
                  {item.icon}
                  {item.label}
                </button>
              ))}
          </div>

          {/* Types registered in config/workless.php, on this instance only */}
          {customPaletteItems.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-rule">
              <p className="text-xs text-faint mb-1">Types de cette instance</p>
              {customPaletteItems.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, item.type)}
                  onClick={(event) => activatePalette(event, item.type)}
                  onPointerDown={rememberPress}
                  className="flex w-full items-center gap-2 rounded-md border border-rule-strong border-dashed bg-surface px-3 py-2 text-sm text-muted cursor-grab hover:bg-raised transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-paper"
                  title="Enregistré dans config/workless.php — voir docs/steps.md"
                >
                  <div className="h-2 w-2 rounded-md bg-faint" />
                  {item.icon}
                  <span className="font-mono text-xs">{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </aside>

        {/* Canvas */}
        {/* overscroll-x-none: Chrome and Edge turn a two-finger horizontal swipe
            into history navigation unless an element claims that axis, which is
            why vertical panning worked and horizontal did not (#111). */}
        <div className="flex-1 bg-ground overscroll-x-none" ref={canvasRef}>
          <ReactFlowProvider>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onInit={setReactFlowInstance}
              // A pointer near a node snaps to its closest handle: 20px (the
              // default) made the last few pixels of a drag feel arbitrary.
              connectionRadius={32}
              onDrop={onDrop}
              onDragOver={onDragOver}
              onNodeClick={onNodeClick}
              onPaneClick={onPaneClick}
              nodeTypes={resolvedNodeTypes}
              edgeTypes={edgeTypes}
              // A trackpad scrolls the canvas like a page and a pinch zooms;
              // a mouse wheel no longer zooms by accident, and drag-to-pan stays.
              panOnScroll
              panOnScrollMode={PanOnScrollMode.Free}
              zoomOnScroll={false}
              // Trackpad users pan with two fingers; a mouse-only user keeps the
              // wheel as zoom behind the platform's modifier.
              zoomActivationKeyCode="Control"
              zoomOnPinch
              fitView
              // 13 detects the colour mode from the document; `colorMode` is
              // gone, and `forceColorMode` is how you pin it.
              forceColorMode="dark"
              deleteKeyCode={["Backspace", "Delete"]}
              snapToGrid={true}
              snapGrid={[15, 15]}
              defaultEdgeOptions={{
                animated: true,
                style: { stroke: "#52525b", strokeWidth: 2 },
              }}
            >
              <Background color="#18181b" gap={16} />
              <Controls className="bg-surface border-rule [&>button]:border-rule-strong [&>button]:bg-raised [&>button]:text-muted [&>button:hover]:bg-rule-strong" />
              {showMinimap && (
                <MiniMap
                  className="bg-surface border-rule"
                  nodeColor={(n) => {
                    const type = n.type;
                    if (type === "trigger" || type === "webhook" || type === "schedule") return "#fafafa";
                    if (type === "condition" || type === "approval" || type === "ai") return "#a1a1aa";
                    return "#52525b";
                  }}
                  maskColor="rgba(9,9,11,0.7)"
                />
              )}
            </ReactFlow>
          </ReactFlowProvider>
        </div>

        {/* Config panel */}
        {showConfig && selectedNode && (
          <StepConfigPanel
            node={selectedNode}
            onClose={() => {
              setShowConfig(false);
              clearSelection();
            }}
            onDelete={handleDeleteNode}
            onApply={handleApplyConfig}
            onLabelChange={handleLabelChange}
          />
        )}

        {/* Execution overlay */}
        {isExecuting && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10">
            <div className="bg-surface border border-rule-strong px-4 py-3 min-w-[280px]">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-2 h-2 rounded-md bg-ochre animate-pulse" />
                <span className="text-sm font-medium text-paper">
                  Exécution en cours...
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-faint">Steps complétés</span>
                  <span className="text-ok">{completedSteps.length}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-faint">En cours</span>
                  <span className="text-ochre">{runningSteps.length}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-faint">Échecs</span>
                  <span className="text-brick">{failedSteps.length}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edge data viewer dialog */}
        {edgeDataDialog.open && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-ground/85"
            onClick={() => setEdgeDataDialog({ open: false })}
          >
            <div
              className="bg-surface border border-rule-strong w-full max-w-lg mx-4 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3 border-b border-rule">
                <h3 className="text-base font-semibold text-ink">
                  Edge Data
                </h3>
                <button
                  onClick={() => setEdgeDataDialog({ open: false })}
                  className="text-muted hover:text-faint text-lg leading-none"
                >
                  &times;
                </button>
              </div>
              <div className="px-5 py-4 space-y-3">
                {edgeDataDialog.sourceLabel && (
                  <div className="text-sm text-faint">
                    <span className="font-medium text-faint">Connection: </span>
                    {edgeDataDialog.sourceLabel}
                    {edgeDataDialog.targetLabel && <> → {edgeDataDialog.targetLabel}</>}
                  </div>
                )}
                <div className="text-sm font-medium text-faint">
                  Last Output Data
                </div>
                <pre className="bg-ground border border-rule rounded-md p-3 text-xs text-faint font-mono overflow-auto max-h-60 whitespace-pre-wrap">
                  {edgeDataDialog.data
                    ? JSON.stringify(edgeDataDialog.data, null, 2)
                    : "No data available"}
                </pre>
              </div>
              <div className="px-5 py-3 border-t border-rule flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => setEdgeDataDialog({ open: false })}
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
