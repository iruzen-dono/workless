import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowLeft, PlayCircle, Plus, Rocket, Save, Trash2 } from "lucide-react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { connectionsApi, stepTypesApi, stepsApi, workflowsApi } from "../lib/api";
import { ErrorCard } from "../components/ui";
import { EASE_OUT } from "../components/motion";
import type { Step, StepConnection, StepTypeField } from "../lib/types";

/**
 * The builder: the graph, literally.
 *
 * The canvas holds the edits (nodes moved, added, removed, config edited) and
 * nothing reaches the API until « Enregistrer ». The save is a reconcile — the
 * same shape the web builder uses: create the new steps, update the ones that
 * exist, delete the ones that left, then diff the connections.
 */

type BuilderData = {
  stepId: number | null;
  label: string;
  step_type: string;
  config: Record<string, unknown>;
};

type BuilderNode = Node<BuilderData, "step">;
type BuilderEdge = Edge<{ connId: number | null; kind: "success" | "error" }>;

/** Liseré de tête par famille de type : entrées, contrôle, incident, actions. */
const TYPE_INK: Record<string, string> = {
  trigger: "var(--signal)",
  webhook: "var(--signal)",
  schedule: "var(--signal)",
  condition: "var(--ochre)",
  delay: "var(--ochre)",
  loop: "var(--ochre)",
  approval: "var(--ochre)",
  error_handler: "var(--brick)",
};

function typeInk(stepType: string): string {
  return TYPE_INK[stepType] ?? "var(--ok)";
}

/**
 * Palette du builder : libellés lisibles pour un humain (« Email », pas
 * « email_send »), et les deux déclencheurs en tête — ce ne sont pas des
 * runners, donc GET /api/steps/types ne les liste pas. Ce sont exactement les
 * types que DispatcherJob::TRIGGER_TYPES accepte à la création.
 */
const STEP_LABELS: Record<string, string> = {
  webhook: "Webhook",
  schedule: "Schedule",
  http_request: "HTTP Request",
  condition: "Condition",
  delay: "Delay",
  email: "Email",
  email_send: "Email (envoi)",
  action: "Action",
  transform: "Transform",
  code: "Code",
  error_handler: "Error Handler",
  loop: "Loop",
  approval: "Approval",
  ai: "AI",
  image: "Image",
  slack_message: "Slack",
  discord_message: "Discord",
  telegram_message: "Telegram",
  whatsapp_message: "WhatsApp",
  database_query: "SQL (lecture)",
  mail_list: "Lire la boîte",
  mail_fetch: "Lire un message",
  sub_workflow: "Sous-workflow",
  file_upload: "Écrire un fichier",
  agent: "Agent (opt-in)",
};
const TRIGGER_TYPES = ["webhook", "schedule"] as const;

/** Variables React Flow branchées sur les tokens Workless Noir. */
const FLOW_VARS = {
  "--xy-background-color": "var(--surface)",
  "--xy-edge-stroke": "var(--rule-strong)",
  "--xy-edge-stroke-width": "1.5",
  "--xy-edge-stroke-selected": "var(--signal)",
  "--xy-connectionline-stroke": "var(--signal)",
  "--xy-connectionline-stroke-width": "1.5",
  "--xy-edge-label-background-color": "var(--surface)",
  "--xy-edge-label-color": "var(--brick)",
  "--xy-handle-background-color": "var(--muted)",
  "--xy-handle-border-color": "var(--raised)",
  "--xy-controls-button-background-color": "var(--raised)",
  "--xy-controls-button-background-color-hover": "var(--surface)",
  "--xy-controls-button-color": "var(--muted)",
  "--xy-controls-button-color-hover": "var(--paper)",
  "--xy-controls-button-border-color": "var(--rule)",
  "--xy-controls-box-shadow": "var(--shadow-1)",
  "--xy-minimap-background-color": "var(--surface)",
  "--xy-minimap-node-background-color": "var(--rule-strong)",
  "--xy-minimap-mask-background-color": "color-mix(in srgb, var(--ground) 72%, transparent)",
  "--xy-minimap-mask-stroke-color": "var(--signal)",
  "--xy-selection-background-color": "var(--signal-soft)",
  "--xy-selection-border": "1px dashed var(--signal)",
} as CSSProperties;

const HANDLE_STYLE: CSSProperties = {
  width: 8,
  height: 8,
  background: "var(--muted)",
  border: "2px solid var(--raised)",
};

function StepNode({ data, selected }: NodeProps<BuilderNode>) {
  const label = data.label || data.step_type;
  return (
    <div
      title={label}
      style={{
        minWidth: 172,
        maxWidth: 240,
        background: "var(--raised)",
        border: `1px solid ${selected ? "var(--signal)" : "var(--rule-strong)"}`,
        borderRadius: "var(--r-md)",
        boxShadow: selected ? "var(--ring), var(--shadow-1)" : "var(--shadow-1)",
        color: "var(--paper)",
        transition: "border-color var(--fast) var(--ease), box-shadow var(--fast) var(--ease)",
      }}
    >
      <div
        aria-hidden
        style={{
          height: 3,
          margin: "-1px -1px 0",
          borderRadius: "var(--r-md) var(--r-md) 0 0",
          background: typeInk(data.step_type),
        }}
      />
      <div style={{ padding: "6px 11px 9px" }}>
        <div
          className="eyebrow"
          style={{ fontSize: 9, lineHeight: 1.4, letterSpacing: "0.14em", color: "var(--muted)" }}
        >
          {data.step_type}
        </div>
        <div
          style={{
            marginTop: 2,
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: "-0.005em",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {label}
        </div>
      </div>
      <Handle type="target" position={Position.Top} style={HANDLE_STYLE} />
      <Handle
        type="source"
        id="success"
        position={Position.Bottom}
        style={{ ...HANDLE_STYLE, left: "35%", background: "var(--signal)" }}
      />
      <Handle
        type="source"
        id="error"
        position={Position.Bottom}
        style={{ ...HANDLE_STYLE, left: "75%", background: "var(--brick)" }}
      />
    </div>
  );
}

const nodeTypes = { step: StepNode } as unknown as NodeTypes;

function stepToNode(s: Step, index: number): BuilderNode {
  return {
    id: `s${s.id}`,
    type: "step",
    position: {
      x: s.position_x ?? 120,
      y: s.position_y ?? 60 + index * 110,
    },
    data: {
      stepId: s.id,
      label: s.label ?? "",
      step_type: s.step_type,
      config: (s.config ?? {}) as Record<string, unknown>,
    },
  };
}

function connToEdge(c: StepConnection): BuilderEdge {
  return {
    id: `c${c.id}`,
    source: `s${c.source_step_id}`,
    target: `s${c.target_step_id}`,
    sourceHandle: c.type === "error" ? "error" : "success",
    type: "smoothstep",
    data: { connId: c.id, kind: c.type },
    style: c.type === "error" ? { stroke: "var(--brick)" } : undefined,
    label: c.type === "error" ? "erreur" : undefined,
  };
}

export default function Builder() {
  const { id } = useParams();
  const wfId = Number(id);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const wfQ = useQuery({
    queryKey: ["workflow", wfId],
    queryFn: () => workflowsApi.get(wfId),
    enabled: Number.isFinite(wfId),
  });
  const stepsQ = useQuery({ queryKey: ["steps", wfId], queryFn: () => stepsApi.list(wfId) });
  const connsQ = useQuery({ queryKey: ["connections", wfId], queryFn: () => connectionsApi.list(wfId) });
  const typesQ = useQuery({ queryKey: ["step-types"], queryFn: () => stepTypesApi.list() });

  const [nodes, setNodes, onNodesChange] = useNodesState<BuilderNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BuilderEdge>([]);

  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [configText, setConfigText] = useState("{}");
  const [configErr, setConfigErr] = useState<string | null>(null);
  const [showRawConfig, setShowRawConfig] = useState(false);
  const [removedSteps, setRemovedSteps] = useState<number[]>([]);
  const [removedConns, setRemovedConns] = useState<number[]>([]);
  const counter = useRef(1);

  const markDirty = useCallback(() => {
    dirtyRef.current = true;
    setDirty(true);
  }, []);

  // The server is the source of truth until the canvas is touched: a refetch
  // (after a save) rebuilds the graph from it.
  useEffect(() => {
    if (!stepsQ.data || !connsQ.data) return;
    if (dirtyRef.current) return;
    setNodes(stepsQ.data.data.map(stepToNode));
    setEdges(connsQ.data.data.map(connToEdge));
  }, [stepsQ.data, connsQ.data, setNodes, setEdges]);

  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedId) ?? null, [nodes, selectedId]);

  useEffect(() => {
    if (!selectedNode) return;
    setConfigText(JSON.stringify(selectedNode.data.config ?? {}, null, 2));
    setConfigErr(null);
    setShowRawConfig(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const handleConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      const kind: "success" | "error" = c.sourceHandle === "error" ? "error" : "success";
      setEdges((eds) =>
        addEdge<BuilderEdge>(
          {
            id: `n${counter.current++}`,
            source: c.source,
            target: c.target,
            sourceHandle: c.sourceHandle ?? null,
            type: "smoothstep",
            data: { connId: null, kind },
            style: kind === "error" ? { stroke: "var(--brick)" } : undefined,
          },
          eds
        )
      );
      markDirty();
    },
    [setEdges, markDirty]
  );

  const updateNodeData = useCallback(
    (nodeId: string, patch: Partial<BuilderData>) => {
      setNodes((ns) => ns.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)));
      markDirty();
    },
    [setNodes, markDirty]
  );

  const deleteSelected = useCallback(() => {
    if (!selectedNode || !selectedId) return;
    const stepId = selectedNode.data.stepId;
    if (stepId != null) setRemovedSteps((rs) => [...rs, stepId]);

    const gone = edges.filter((e) => e.source === selectedId || e.target === selectedId);
    const connIds = gone.map((e) => e.data?.connId).filter((x): x is number => typeof x === "number");
    if (connIds.length) setRemovedConns((rc) => [...rc, ...connIds]);

    setEdges((es) => es.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setNodes((ns) => ns.filter((n) => n.id !== selectedId));
    setSelectedId(null);
    markDirty();
  }, [selectedNode, selectedId, edges, setEdges, setNodes, markDirty]);

  const addStep = (type: string) => {
    const idr = `n${counter.current++}`;
    const node: BuilderNode = {
      id: idr,
      type: "step",
      position: { x: 160 + (nodes.length % 4) * 60, y: 60 + (nodes.length % 6) * 110 },
      data: { stepId: null, label: "", step_type: type, config: {} },
    };
    setNodes((ns) => [...ns, node]);
    setSelectedId(idr);
    markDirty();
  };

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      // 1. new steps get their real ids first: the edges need them.
      const stepIdByNode: Record<string, number> = {};
      for (const n of nodes) if (n.data.stepId != null) stepIdByNode[n.id] = n.data.stepId;

      for (const n of nodes) {
        if (n.data.stepId != null) continue;
        const res = await stepsApi.create(wfId, {
          step_type: n.data.step_type as Step["step_type"],
          label: n.data.label || null,
          config: n.data.config as Step["config"],
          position_x: Math.round(n.position.x),
          position_y: Math.round(n.position.y),
        });
        stepIdByNode[n.id] = res.data.id;
      }

      // 2. existing steps: the whole editable triple, so a move is saved.
      for (const n of nodes) {
        if (n.data.stepId == null) continue;
        await stepsApi.update(wfId, n.data.stepId, {
          label: n.data.label || null,
          config: n.data.config as Step["config"],
          position_x: Math.round(n.position.x),
          position_y: Math.round(n.position.y),
        });
      }

      // 3. removals, then the new edges.
      for (const sid of removedSteps) await stepsApi.delete(wfId, sid);
      for (const cid of removedConns) await connectionsApi.remove(wfId, cid);

      for (const e of edges) {
        if (e.data?.connId != null) continue;
        const source = stepIdByNode[e.source];
        const target = stepIdByNode[e.target];
        if (!source || !target) continue;
        await connectionsApi.create(wfId, {
          source_step_id: source,
          target_step_id: target,
          type: e.data?.kind ?? "success",
        });
      }

      setRemovedSteps([]);
      setRemovedConns([]);
      dirtyRef.current = false;
      setDirty(false);

      await qc.invalidateQueries({ queryKey: ["steps", wfId] });
      await qc.invalidateQueries({ queryKey: ["connections", wfId] });
      await qc.invalidateQueries({ queryKey: ["workflow", wfId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  };

  const deploy = async () => {
    setError(null);
    try {
      await workflowsApi.deploy(wfId);
      await qc.invalidateQueries({ queryKey: ["workflow", wfId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Déploiement impossible");
    }
  };

  const run = async () => {
    setError(null);
    try {
      const res = await workflowsApi.execute(wfId);
      navigate(`/runs/${res.data.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Exécution impossible");
    }
  };

  const types = typesQ.data?.data ?? [];
  // The runner describes its own config (GET /api/steps/types → fields): the
  // form is drawn from that, never from a copy in the client. Three types are
  // not runners (schedule, trigger, webhook) and database_query has no
  // DescribesConfig: their fields are written here, as StepConfigPanel does on
  // the web side.
  const datasets: string[] = typesQ.data?.meta?.datasets ?? ["executions", "workflows", "steps"];
  const manualFields: Record<string, StepTypeField[]> = {
    schedule: [
      {
        key: "cron",
        label: "Quand (cron)",
        type: "text",
        required: true,
        placeholder: "0 9 * * 1-5",
        help:
          "5 champs : minute heure jour mois jour-semaine. 0 9 * * 1-5 = 9 h, du lundi au vendredi ; " +
          "*/15 * * * * = toutes les 15 min.",
      },
    ],
    database_query: [
      {
        key: "dataset",
        label: "Dataset",
        type: "select",
        required: true,
        options: datasets.map((d) => ({ label: d, value: d })),
        help: "Les lignes de cette table dans ton workspace ; le moteur écrit la requête (pas de SQL libre).",
      },
      {
        key: "limit",
        label: "Row limit",
        type: "number",
        required: false,
        placeholder: "100",
        help: "Plafonné à 1000 par le runner.",
      },
    ],
  };
  const stepTypeOfSelection = selectedNode?.data.step_type ?? "";
  const isTriggerNoConfig = stepTypeOfSelection === "webhook";
  const selectedTypeInfo = selectedNode
    ? types.find((t) => t.type === selectedNode.data.step_type)
    : undefined;
  const configFields = manualFields[stepTypeOfSelection] ?? selectedTypeInfo?.fields ?? [];
  const hasConfigForm = configFields.length > 0;
  const workflow = wfQ.data?.data;
  const stepCountLabel = `${nodes.length} étape${nodes.length > 1 ? "s" : ""}`;
  const linkCountLabel = `${edges.length} lien${edges.length > 1 ? "s" : ""}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 150px)", minHeight: 520 }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <Link
              to={`/workflows/${wfId}`}
              className="btn ghost sm"
              style={{ marginLeft: -9, maxWidth: 360 }}
              title="Retour au workflow"
            >
              <ArrowLeft size={12} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {workflow?.name ?? `Workflow #${wfId}`}
              </span>
            </Link>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 2 }}>
            <h1 style={{ fontSize: 28, lineHeight: 1.05 }}>Builder</h1>
            {workflow?.status && <span className="eyebrow">{workflow.status}</span>}
            {dirty && <span className="pill ochre">non enregistré</span>}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn" onClick={() => void deploy()} title="Rendre le workflow actif">
            <Rocket size={12} /> Déployer
          </button>
          <button className="btn" onClick={() => void run()} title="Lancer une exécution maintenant">
            <PlayCircle size={12} /> Exécuter
          </button>
          <button
            className="btn primary"
            disabled={!dirty || saving}
            onClick={() => void save()}
            title={dirty ? "Enregistrer les changements du plan" : "Aucun changement à enregistrer"}
          >
            {saving ? (
              "Enregistrement…"
            ) : (
              <>
                <Save size={12} /> Enregistrer
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ marginTop: 10 }}>
          <ErrorCard message={error} />
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0, marginTop: 12 }}>
        <div className="card" style={{ flex: 1, minWidth: 0, position: "relative" }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            onNodeClick={(_, n) => setSelectedId(n.id)}
            onPaneClick={() => setSelectedId(null)}
            nodeTypes={nodeTypes}
            fitView
            deleteKeyCode={null}
            proOptions={{ hideAttribution: true }}
            forceColorMode="dark"
            style={FLOW_VARS}
          >
            <Background gap={22} color="var(--rule-strong)" bgColor="var(--surface)" />
            <Controls
              showInteractive={false}
              style={{
                margin: 12,
                border: "1px solid var(--rule)",
                borderRadius: "var(--r-sm)",
                overflow: "hidden",
              }}
            />
            <MiniMap
              pannable
              zoomable
              width={168}
              height={108}
              nodeColor="var(--rule-strong)"
              nodeStrokeColor="var(--rule-strong)"
              nodeBorderRadius={3}
              maskColor="color-mix(in srgb, var(--ground) 72%, transparent)"
              maskStrokeColor="var(--signal)"
              style={{
                margin: 12,
                border: "1px solid var(--rule)",
                borderRadius: "var(--r-sm)",
                overflow: "hidden",
              }}
            />
          </ReactFlow>
        </div>

        <aside
          style={{
            width: 300,
            minWidth: 300,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            overflowY: "auto",
            paddingBottom: 2,
          }}
        >
          {selectedNode ? (
            <motion.div
              key={selectedNode.id}
              className="card"
              style={{ flexShrink: 0 }}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
            >
              <div
                style={{
                  padding: "11px 13px 10px",
                  borderBottom: "1px solid var(--rule)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="eyebrow">Étape</div>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      marginTop: 2,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {selectedNode.data.label || selectedNode.data.step_type}
                  </div>
                </div>
                <span className={`pill ${selectedNode.data.stepId == null ? "signal" : "idle"}`}>
                  {selectedNode.data.stepId == null ? "nouvelle" : `#${selectedNode.data.stepId}`}
                </span>
              </div>

              <div style={{ padding: "12px 13px", display: "flex", flexDirection: "column", gap: 11 }}>
                <div>
                  <label className="eyebrow" htmlFor="b-label" style={{ display: "block", marginBottom: 4 }}>
                    Libellé
                  </label>
                  <input
                    id="b-label"
                    className="input"
                    value={selectedNode.data.label}
                    placeholder="Nom lisible de l'étape"
                    onChange={(e) => updateNodeData(selectedNode.id, { label: e.target.value })}
                  />
                </div>

                <div>
                  <label className="eyebrow" htmlFor="b-type" style={{ display: "block", marginBottom: 4 }}>
                    Type
                  </label>
                  <select
                    id="b-type"
                    className="input"
                    value={selectedNode.data.step_type}
                    onChange={(e) => updateNodeData(selectedNode.id, { step_type: e.target.value })}
                  >
                    {types.length === 0 && (
                      <option value={selectedNode.data.step_type}>{selectedNode.data.step_type}</option>
                    )}
                    {types.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.type}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <label className="eyebrow" htmlFor="b-config">
                      {hasConfigForm && !showRawConfig
                        ? "Configuration"
                        : isTriggerNoConfig
                          ? "Déclencheur"
                          : "Config (JSON)"}
                    </label>
                    <span
                      className="eyebrow"
                      style={{ textTransform: "none", letterSpacing: 0, color: "var(--faint)" }}
                    >
                      {hasConfigForm && !showRawConfig
                        ? `${configFields.length} champ${configFields.length > 1 ? "s" : ""}`
                        : isTriggerNoConfig
                          ? ""
                          : "objet JSON"}
                    </span>
                  </div>

                  {hasConfigForm && !showRawConfig ? (
                    <div style={{ display: "grid", gap: 10 }}>
                      {configFields.map((field) => {
                        const cfg = (selectedNode.data.config ?? {}) as Record<string, unknown>;
                        const raw = cfg[field.key];
                        const value = raw === undefined || raw === null ? "" : String(raw);
                        const setValue = (next: string) => {
                          const merged = { ...cfg };
                          if (next === "") delete merged[field.key];
                          else merged[field.key] = next;
                          updateNodeData(selectedNode.id, { config: merged });
                        };
                        const fieldId = `b-field-${field.key}`;
                        return (
                          <div key={field.key}>
                            <label
                              className="eyebrow"
                              htmlFor={fieldId}
                              style={{ display: "block", marginBottom: 4 }}
                            >
                              {field.label}
                              {field.required ? " *" : ""}
                            </label>
                            {field.type === "select" ? (
                              <select
                                id={fieldId}
                                className="input"
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                              >
                                <option value="">—</option>
                                {(field.options ?? []).map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            ) : field.type === "textarea" ? (
                              <textarea
                                id={fieldId}
                                className="input"
                                style={{ minHeight: 80 }}
                                placeholder={field.placeholder}
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                              />
                            ) : (
                              <input
                                id={fieldId}
                                className="input"
                                type={
                                  field.type === "number"
                                    ? "number"
                                    : field.type === "password"
                                      ? "password"
                                      : "text"
                                }
                                placeholder={field.placeholder}
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                              />
                            )}
                            {field.help && (
                              <p style={{ fontSize: 11, color: "var(--faint)", marginTop: 4 }}>
                                {field.help}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : isTriggerNoConfig ? (
                    <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5, margin: 0 }}>
                      Rien à configurer : le moteur génère l&apos;URL du webhook à l&apos;enregistrement.
                    </p>
                  ) : (
                    <>
                      <textarea
                        id="b-config"
                        className="input"
                        style={{ minHeight: 170, borderColor: configErr ? "var(--brick)" : undefined }}
                        spellCheck={false}
                        aria-invalid={configErr != null}
                        value={configText}
                        onChange={(e) => {
                          const text = e.target.value;
                          setConfigText(text);
                          try {
                            const parsed = JSON.parse(text || "{}");
                            if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
                              throw new Error("objet JSON attendu");
                            }
                            setConfigErr(null);
                            updateNodeData(selectedNode.id, { config: parsed as Record<string, unknown> });
                          } catch (err) {
                            setConfigErr(err instanceof Error ? err.message : "JSON invalide");
                          }
                        }}
                      />
                      {!hasConfigForm && (
                        <p style={{ fontSize: 11, color: "var(--faint)", marginTop: 5 }}>
                          Ce type ne décrit pas ses champs : écris sa config en JSON (voir docs/steps.md).
                        </p>
                      )}
                    </>
                  )}
                  {configErr && !(hasConfigForm && !showRawConfig) && (
                    <div role="alert" style={{ color: "var(--brick)", fontSize: 11, marginTop: 5 }}>
                      {configErr}
                    </div>
                  )}
                  {hasConfigForm && (
                    <button
                      type="button"
                      className="btn sm"
                      style={{ marginTop: 8 }}
                      onClick={() => {
                        if (!showRawConfig) {
                          setConfigText(JSON.stringify(selectedNode.data.config ?? {}, null, 2));
                          setConfigErr(null);
                        }
                        setShowRawConfig(!showRawConfig);
                      }}
                    >
                      {showRawConfig ? "Revenir au formulaire" : "Éditer la config brute (JSON)"}
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  padding: "9px 13px",
                  borderTop: "1px solid var(--rule)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span className="eyebrow" style={{ textTransform: "none", letterSpacing: 0 }}>
                  {selectedNode.data.stepId == null ? "nouvelle étape" : `step #${selectedNode.data.stepId}`}
                </span>
                <span style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    className="btn sm"
                    onClick={() => setSelectedId(null)}
                    title="Revenir à la palette pour ajouter une étape"
                  >
                    <Plus size={11} /> Étape
                  </button>
                  <button className="btn sm danger" onClick={deleteSelected} title="Retirer l'étape du plan">
                    <Trash2 size={11} /> Supprimer
                  </button>
                </span>
              </div>
            </motion.div>
          ) : (
            <div className="card" style={{ flexShrink: 0 }}>
              <div style={{ padding: "11px 13px 10px", borderBottom: "1px solid var(--rule)" }}>
                <div className="eyebrow">Ajouter une étape</div>
                <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 3 }}>
                  Choisis un type : il se pose sur le plan.
                </div>
              </div>
              <div
                style={{
                  padding: 6,
                  maxHeight: 360,
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                }}
              >
                {typesQ.isLoading && (
                  <>
                    {[0, 1, 2, 3, 4].map((row) => (
                      <div key={row} className="skeleton" style={{ height: 22, margin: "4px 4px" }} />
                    ))}
                  </>
                )}
                {!typesQ.isLoading && types.length === 0 && (
                  <div style={{ padding: "10px 8px", color: "var(--faint)", fontSize: 12 }}>
                    Aucun type disponible.
                  </div>
                )}
                {[
                  ...TRIGGER_TYPES.map((type) => ({ type, label: STEP_LABELS[type] ?? type })),
                  ...types.map((t) => ({ type: t.type, label: STEP_LABELS[t.type] ?? t.type })),
                ].map((t) => (
                  <button
                    key={t.type}
                    className="btn ghost sm"
                    style={{
                      width: "100%",
                      height: 28,
                      justifyContent: "space-between",
                      padding: "0 8px",
                    }}
                    onClick={() => addStep(t.type)}
                    title={`Ajouter une étape ${t.type}`}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <span
                        aria-hidden
                        style={{
                          width: 3,
                          height: 11,
                          borderRadius: "var(--r-pill)",
                          background: typeInk(t.type),
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 12,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {t.label}
                      </span>
                    </span>
                    <Plus size={11} style={{ color: "var(--faint)", flexShrink: 0 }} />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ padding: "0 2px" }}>
            <div className="eyebrow" style={{ marginBottom: 4 }}>
              Aide
            </div>
            <div style={{ color: "var(--faint)", fontSize: 11, lineHeight: 1.6 }}>
              Tire un lien du bas d&apos;une étape (bleu = succès, rouge = erreur) vers le haut d&apos;une
              autre. Clique une étape pour l&apos;éditer. Rien ne part tant que tu n&apos;as pas cliqué
              « Enregistrer ».
            </div>
          </div>

          <div
            style={{
              marginTop: "auto",
              paddingTop: 10,
              borderTop: "1px solid var(--rule)",
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span className="eyebrow">Plan</span>
            <span className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
              {stepCountLabel} · {linkCountLabel}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
