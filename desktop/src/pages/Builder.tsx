import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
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
import type { Step, StepConnection } from "../lib/types";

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

function StepNode({ data, selected }: NodeProps<BuilderNode>) {
  return (
    <div
      style={{
        padding: "6px 10px 8px",
        minWidth: 156,
        background: "var(--raised)",
        border: `1px solid ${selected ? "var(--signal)" : "var(--rule-strong)"}`,
        boxShadow: selected ? "0 0 0 3px var(--signal-soft)" : "none",
        fontFamily: "var(--mono)",
        fontSize: 11,
        color: "var(--paper)",
      }}
    >
      <Handle type="target" position={Position.Top} style={{ width: 8, height: 8 }} />
      <div className="eyebrow" style={{ fontSize: 9 }}>
        {data.step_type}
      </div>
      <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {data.label || data.step_type}
      </div>
      <Handle
        type="source"
        id="success"
        position={Position.Bottom}
        style={{ width: 8, height: 8, left: "35%" }}
      />
      <Handle
        type="source"
        id="error"
        position={Position.Bottom}
        style={{ width: 8, height: 8, left: "75%", background: "var(--brick)" }}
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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 150px)", minHeight: 520 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <div>
          <Link to={`/workflows/${wfId}`} style={{ fontSize: 11 }}>
            ← {wfQ.data?.data.name ?? `Workflow #${wfId}`}
          </Link>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <h1 style={{ fontSize: 21, fontWeight: 600 }}>Builder</h1>
            <span className="eyebrow">{wfQ.data?.data.status ?? ""}</span>
            {dirty && <span className="pill ochre">non enregistré</span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn sm" onClick={() => void deploy()} title="Rendre le workflow actif">
            Déployer
          </button>
          <button className="btn sm" onClick={() => void run()} title="Lancer une exécution maintenant">
            Exécuter
          </button>
          <button className="btn sm primary" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ marginTop: 8 }}>
          <ErrorCard message={error} />
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 0, marginTop: 10 }}>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            border: "1px solid var(--rule)",
            background: "var(--surface)",
          }}
        >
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
            style={{ background: "var(--surface)" }}
          >
            <Background gap={22} color="var(--rule-strong)" />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor="var(--rule-strong)" maskColor="rgba(27,26,21,0.06)" />
          </ReactFlow>
        </div>

        <aside style={{ width: 290, minWidth: 290, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
          {selectedNode ? (
            <div className="card" style={{ padding: 12 }}>
              <div className="eyebrow" style={{ marginBottom: 8 }}>
                Étape
              </div>

              <label className="eyebrow" htmlFor="b-label">
                Libellé
              </label>
              <input
                id="b-label"
                className="input"
                style={{ marginBottom: 8 }}
                value={selectedNode.data.label}
                onChange={(e) => updateNodeData(selectedNode.id, { label: e.target.value })}
              />

              <label className="eyebrow" htmlFor="b-type">
                Type
              </label>
              <select
                id="b-type"
                className="input"
                style={{ marginBottom: 8 }}
                value={selectedNode.data.step_type}
                onChange={(e) => updateNodeData(selectedNode.id, { step_type: e.target.value })}
              >
                {types.length === 0 && <option value={selectedNode.data.step_type}>{selectedNode.data.step_type}</option>}
                {types.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.type}
                  </option>
                ))}
              </select>

              <label className="eyebrow" htmlFor="b-config">
                Config (JSON)
              </label>
              <textarea
                id="b-config"
                className="input"
                style={{ marginTop: 4, minHeight: 160 }}
                spellCheck={false}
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
              {configErr && <div style={{ color: "var(--brick)", fontSize: 11, marginTop: 4 }}>{configErr}</div>}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
                <span className="eyebrow">
                  {selectedNode.data.stepId == null ? "nouvelle étape" : `step #${selectedNode.data.stepId}`}
                </span>
                <button className="btn sm danger" onClick={deleteSelected}>
                  Supprimer
                </button>
              </div>
            </div>
          ) : (
            <div className="card" style={{ padding: 12 }}>
              <div className="eyebrow" style={{ marginBottom: 8 }}>
                Ajouter une étape
              </div>
              {typesQ.isLoading && <div style={{ color: "var(--faint)", fontSize: 12 }}>Chargement…</div>}
              {types.map((t) => (
                <button
                  key={t.type}
                  className="linkish"
                  style={{ display: "block", padding: "3px 0", fontSize: 12 }}
                  onClick={() => addStep(t.type)}
                >
                  + {t.type}
                </button>
              ))}
              <div className="eyebrow" style={{ marginTop: 12, marginBottom: 4 }}>
                Aide
              </div>
              <div style={{ color: "var(--faint)", fontSize: 11, lineHeight: 1.6 }}>
                Tire un lien du bas d&apos;une étape (vert = succès, rouge = erreur) vers le haut d&apos;une
                autre. Clique une étape pour l&apos;éditer. Rien ne part tant que tu n&apos;as pas cliqué
                « Enregistrer ».
              </div>
            </div>
          )}

          <div style={{ color: "var(--faint)", fontSize: 11 }}>
            {nodes.length} étape{nodes.length > 1 ? "s" : ""} · {edges.length} lien{edges.length > 1 ? "s" : ""}
          </div>
        </aside>
      </div>
    </div>
  );
}
