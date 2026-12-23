import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { LayoutTemplate, Plus, RefreshCw, Search, Upload } from "lucide-react";
import { templatesApi, workflowsApi } from "../lib/api";
import type { Step, Workflow } from "../lib/types";
import { getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

type WorkflowStatus = Workflow["status"];

type ImportPayload = {
  name: string;
  description?: string | null;
  steps: Partial<Step>[];
  connections?: { source_step_index: number; target_step_index: number; type?: "success" | "error" }[];
};

const STATUS_META: Record<WorkflowStatus, { label: string; ink: "ok" | "ochre" | "idle" }> = {
  draft: { label: "brouillon", ink: "idle" },
  active: { label: "actif", ink: "ok" },
  paused: { label: "en pause", ink: "ochre" },
  archived: { label: "archivé", ink: "idle" },
};

const STATUS_OPTIONS: { value: "all" | WorkflowStatus; label: string }[] = [
  { value: "all", label: "Tous les statuts" },
  { value: "draft", label: "Brouillons" },
  { value: "active", label: "Actifs" },
  { value: "paused", label: "En pause" },
  { value: "archived", label: "Archivés" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erreur inconnue";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function slugify(value: string): string {
  const slug = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "workflow" : slug;
}

/** Reads either the export shape (`{ name, steps, connections }`) or a wrapped one. */
function parseImportFile(text: string): ImportPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Le fichier n'est pas un JSON valide.");
  }

  const raw = asRecord(parsed);
  if (!raw) throw new Error("Le fichier doit contenir un objet JSON.");

  const inner = asRecord(raw.workflow);
  const source = inner ?? raw;
  const name = asString(source.name) ?? asString(raw.name) ?? "Workflow importé";
  const description = asString(source.description) ?? asString(raw.description) ?? null;

  const rawSteps = Array.isArray(source.steps)
    ? source.steps
    : Array.isArray(raw.steps)
      ? raw.steps
      : [];

  if (rawSteps.length === 0) {
    throw new Error("Le fichier ne contient aucune étape à importer.");
  }

  const steps: Partial<Step>[] = rawSteps.map((entry) => {
    const step = asRecord(entry) ?? {};
    const position = asRecord(step.position);
    const stepType = asString(step.step_type) ?? asString(step.type) ?? "action";
    const config = asRecord(step.config) ?? {};
    const label = asString(step.label);
    const positionX = asNumber(step.position_x) ?? asNumber(position?.x) ?? 250;
    const positionY = asNumber(step.position_y) ?? asNumber(position?.y) ?? 0;

    const row: Partial<Step> = {
      step_type: stepType as Step["step_type"],
      config,
      position_x: positionX,
      position_y: positionY,
    };
    if (label !== null) row.label = label;
    return row;
  });

  const rawConnections = Array.isArray(source.connections)
    ? source.connections
    : Array.isArray(raw.connections)
      ? raw.connections
      : [];

  const connections = rawConnections.map((entry) => {
    const connection = asRecord(entry) ?? {};
    const type = asString(connection.type) === "error" ? ("error" as const) : ("success" as const);
    return {
      source_step_index: asNumber(connection.source_step_index) ?? 0,
      target_step_index: asNumber(connection.target_step_index) ?? 0,
      type,
    };
  });

  // The server owns the import: it maps step indexes to rows and rebuilds the
  // edges. Sending a partial graph here would lose every connection.
  return { name, description, steps, connections };
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card" style={{ padding: "10px 12px", minWidth: 0 }}>
      <div className="eyebrow">{label}</div>
      <div style={{ fontFamily: "var(--mono)", fontSize: 20, marginTop: 2, lineHeight: 1.2 }}>{value}</div>
      {hint && <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

export default function Workflows() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | WorkflowStatus>("all");
  const [showCreate, setShowCreate] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "brick"; text: string } | null>(null);
  const [exportingId, setExportingId] = useState<number | null>(null);

  const isAdmin = getUser()?.role === "admin";

  const workflowsQuery = useQuery({
    queryKey: ["workflows"],
    queryFn: () => workflowsApi.list(),
  });

  const templatesQuery = useQuery({
    queryKey: ["templates"],
    queryFn: () => templatesApi.list(),
    enabled: showTemplates,
  });

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; description: string | null }) =>
      workflowsApi.create({ name: payload.name, description: payload.description, status: "draft" }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      setShowCreate(false);
      setNewName("");
      setNewDescription("");
      navigate(`/workflows/${res.data.id}`);
    },
  });

  const importMutation = useMutation({
    mutationFn: (payload: ImportPayload) => workflowsApi.import(payload),
  });

  const cloneMutation = useMutation({
    mutationFn: (id: number) => workflowsApi.clone(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      navigate(`/workflows/${res.data.id}`);
    },
    onError: (err) => setNotice({ kind: "brick", text: `Duplication impossible : ${errorMessage(err)}` }),
  });

  const runMutation = useMutation({
    mutationFn: (id: number) => workflowsApi.execute(id),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["runs"] });
      navigate(`/runs/${res.data.id}`);
    },
    onError: (err) => setNotice({ kind: "brick", text: `Lancement impossible : ${errorMessage(err)}` }),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: number) => workflowsApi.delete(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      setNotice({ kind: "ok", text: "Workflow archivé." });
    },
    onError: (err) => setNotice({ kind: "brick", text: `Archivage impossible : ${errorMessage(err)}` }),
  });

  const instantiateMutation = useMutation({
    mutationFn: (key: string) => templatesApi.instantiate(key),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      setShowTemplates(false);
      navigate(`/workflows/${res.data.id}`);
    },
  });

  const onImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setNotice(null);
    try {
      const payload = parseImportFile(await file.text());
      const res = await importMutation.mutateAsync(payload);
      void qc.invalidateQueries({ queryKey: ["workflows"] });
      navigate(`/workflows/${res.data.id}`);
    } catch (err) {
      setNotice({ kind: "brick", text: `Import impossible : ${errorMessage(err)}` });
    }
  };

  const downloadExport = async (workflow: Workflow) => {
    setExportingId(workflow.id);
    setNotice(null);
    try {
      const res = await workflowsApi.export(workflow.id);
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slugify(workflow.name)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // The object URL stays alive long enough for the browser to start the
      // download; revoking it immediately cancels the save in some webviews.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setNotice({ kind: "ok", text: `« ${workflow.name} » exporté en JSON.` });
    } catch (err) {
      setNotice({ kind: "brick", text: `Export impossible : ${errorMessage(err)}` });
    } finally {
      setExportingId(null);
    }
  };

  const submitCreate = (event: FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    if (name === "") return;
    createMutation.mutate({ name, description: newDescription.trim() || null });
  };

  const all = workflowsQuery.data?.data ?? [];
  const counts = {
    total: all.length,
    active: all.filter((workflow) => workflow.status === "active").length,
    draft: all.filter((workflow) => workflow.status === "draft").length,
    archived: all.filter((workflow) => workflow.status === "archived").length,
  };

  const needle = search.trim().toLowerCase();
  const filtered = all.filter((workflow) => {
    if (status !== "all" && workflow.status !== status) return false;
    if (needle === "") return true;
    const haystack = [workflow.name, workflow.description ?? "", ...(workflow.tags ?? [])]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });

  const openCreate = () => {
    createMutation.reset();
    setShowCreate(true);
  };

  const openTemplates = () => {
    instantiateMutation.reset();
    setShowTemplates(true);
  };

  return (
    <div>
      <PageHeader
        eyebrow="02 — atelier"
        title="Workflows"
        actions={
          <>
            <button
              className="btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={importMutation.isPending}
              title="Importer un workflow depuis un fichier JSON"
            >
              <Upload size={12} /> {importMutation.isPending ? "Import…" : "Importer"}
            </button>
            <button className="btn" onClick={openTemplates} title="Partir d'un modèle livré avec l'instance">
              <LayoutTemplate size={12} /> Modèles
            </button>
            <button className="btn primary" onClick={openCreate} title="Créer un workflow vide">
              <Plus size={12} /> Nouveau
            </button>
          </>
        }
      >
        Créez, importez, lancez et exportez les workflows de cet espace.
      </PageHeader>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={(event) => void onImportFile(event)}
      />

      {notice && (
        <div
          role={notice.kind === "brick" ? "alert" : "status"}
          style={{
            marginBottom: 12,
            padding: "8px 10px",
            border: `1px solid ${notice.kind === "brick" ? "var(--brick)" : "var(--ok)"}`,
            background: notice.kind === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
            color: notice.kind === "brick" ? "var(--brick)" : "var(--ok)",
            fontSize: 12,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <span>{notice.text}</span>
          <button className="btn ghost sm" onClick={() => setNotice(null)}>
            Fermer
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 16 }}>
        <Tile label="Workflows" value={workflowsQuery.isLoading ? "…" : String(counts.total)} hint="dans cet espace" />
        <Tile label="Actifs" value={workflowsQuery.isLoading ? "…" : String(counts.active)} hint="déployés" />
        <Tile label="Brouillons" value={workflowsQuery.isLoading ? "…" : String(counts.draft)} hint="pas encore déployés" />
        <Tile label="Archivés" value={workflowsQuery.isLoading ? "…" : String(counts.archived)} hint="hors service" />
      </div>

      <div
        className="card"
        style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 10px", marginBottom: 12 }}
      >
        <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
          <Search
            size={12}
            style={{ position: "absolute", left: 8, top: 9, color: "var(--faint)", pointerEvents: "none" }}
          />
          <input
            className="input"
            style={{ paddingLeft: 26 }}
            placeholder="Rechercher par nom, description ou tag…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Rechercher un workflow"
          />
        </div>
        <select
          className="input"
          style={{ width: 170 }}
          value={status}
          onChange={(event) => setStatus(event.target.value as "all" | WorkflowStatus)}
          aria-label="Filtrer par statut"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          className="btn ghost"
          onClick={() => void workflowsQuery.refetch()}
          disabled={workflowsQuery.isFetching}
          title="Rafraîchir la liste"
          aria-label="Rafraîchir la liste"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="card">
        {workflowsQuery.isError && (
          <div style={{ padding: 10 }}>
            <ErrorCard message={`Workflows illisibles : ${errorMessage(workflowsQuery.error)}`} />
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => void workflowsQuery.refetch()}>
              Réessayer
            </button>
          </div>
        )}

        {workflowsQuery.isLoading && (
          <div
            style={{
              padding: 18,
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: "var(--muted)",
              fontSize: 12,
            }}
          >
            <span className="spinner" /> Chargement…
          </div>
        )}

        {workflowsQuery.data && all.length === 0 && (
          <Empty>
            Aucun workflow pour l&apos;instant. Créez-en un, partez d&apos;un modèle ou importez un fichier JSON.
          </Empty>
        )}

        {workflowsQuery.data && all.length > 0 && filtered.length === 0 && (
          <Empty>Aucun workflow ne correspond à cette recherche ou à ce filtre.</Empty>
        )}

        {workflowsQuery.data && filtered.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Workflow</th>
                <th>Statut</th>
                <th>Mis à jour</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((workflow) => (
                <tr key={workflow.id}>
                  <td>
                    <Link to={`/workflows/${workflow.id}`} style={{ fontWeight: 600 }}>
                      {workflow.name}
                    </Link>
                    <div className="mono" style={{ color: "var(--faint)", fontSize: 10, marginTop: 1 }}>
                      #{workflow.id}
                    </div>
                    {workflow.description && (
                      <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 2 }}>{workflow.description}</div>
                    )}
                    {(workflow.tags ?? []).length > 0 && (
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                        {(workflow.tags ?? []).map((tag) => (
                          <span key={tag} className="pill idle" style={{ textTransform: "none", letterSpacing: 0 }}>
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`pill ${STATUS_META[workflow.status].ink}`}>
                      {STATUS_META[workflow.status].label}
                    </span>
                  </td>
                  <td style={{ color: "var(--faint)", whiteSpace: "nowrap" }} title={fmtDate(workflow.updated_at)}>
                    {fmtRelative(workflow.updated_at)}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      <Link className="btn sm" to={`/workflows/${workflow.id}`}>
                        Ouvrir
                      </Link>
                      <Link className="btn sm ghost" to={`/workflows/${workflow.id}/build`}>
                        Builder
                      </Link>
                      <button
                        className="btn sm"
                        disabled={runMutation.isPending}
                        onClick={() => runMutation.mutate(workflow.id)}
                        title="Lancer une exécution manuelle"
                      >
                        Lancer
                      </button>
                      <button
                        className="btn sm ghost"
                        disabled={cloneMutation.isPending}
                        onClick={() => cloneMutation.mutate(workflow.id)}
                        title="Dupliquer ce workflow"
                      >
                        Dupliquer
                      </button>
                      <button
                        className="btn sm ghost"
                        disabled={exportingId === workflow.id}
                        onClick={() => void downloadExport(workflow)}
                        title="Télécharger le workflow en JSON"
                      >
                        {exportingId === workflow.id ? "Export…" : "Exporter"}
                      </button>
                      <button
                        className="btn sm danger"
                        disabled={!isAdmin || archiveMutation.isPending || workflow.status === "archived"}
                        title={
                          !isAdmin
                            ? "Réservé aux administrateurs"
                            : workflow.status === "archived"
                              ? "Déjà archivé"
                              : "Archiver ce workflow"
                        }
                        onClick={() => {
                          if (window.confirm(`Archiver « ${workflow.name} » ?`)) archiveMutation.mutate(workflow.id);
                        }}
                      >
                        Archiver
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCreate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nouveau workflow"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowCreate(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(27, 26, 21, 0.38)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 60,
          }}
        >
          <form
            className="card-raised"
            onSubmit={submitCreate}
            style={{ width: 440, maxWidth: "100%", padding: 18 }}
          >
            <div className="eyebrow">Nouveau workflow</div>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginTop: 2, marginBottom: 12 }}>
              Créer un workflow vide
            </h2>

            <label className="eyebrow" htmlFor="wf-name">
              Nom
            </label>
            <input
              id="wf-name"
              className="input"
              style={{ marginTop: 4, marginBottom: 12 }}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Relance des factures"
              autoFocus
              required
            />

            <label className="eyebrow" htmlFor="wf-description">
              Description
            </label>
            <textarea
              id="wf-description"
              className="input"
              style={{ marginTop: 4, marginBottom: 12 }}
              value={newDescription}
              onChange={(event) => setNewDescription(event.target.value)}
              placeholder="Ce que fait ce workflow, en une phrase."
            />

            {createMutation.isError && (
              <div
                role="alert"
                style={{
                  marginBottom: 10,
                  padding: "7px 9px",
                  border: "1px solid var(--brick)",
                  background: "var(--brick-soft)",
                  color: "var(--brick)",
                  fontSize: 12,
                }}
              >
                Création impossible : {errorMessage(createMutation.error)}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn ghost" onClick={() => setShowCreate(false)}>
                Annuler
              </button>
              <button
                type="submit"
                className="btn primary"
                disabled={createMutation.isPending || newName.trim() === ""}
              >
                {createMutation.isPending ? "Création…" : "Créer"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showTemplates && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Modèles de workflow"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowTemplates(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(27, 26, 21, 0.38)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 60,
          }}
        >
          <div
            className="card-raised"
            style={{ width: 620, maxWidth: "100%", maxHeight: "80vh", display: "flex", flexDirection: "column" }}
          >
            <div
              style={{
                padding: "14px 16px 10px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: 8,
              }}
            >
              <div>
                <div className="eyebrow">Modèles</div>
                <h2 style={{ fontSize: 16, fontWeight: 600, marginTop: 2 }}>Partir d&apos;un modèle</h2>
              </div>
              <button className="btn ghost sm" onClick={() => setShowTemplates(false)}>
                Fermer
              </button>
            </div>
            <hr className="hairline" />
            <div style={{ overflowY: "auto", padding: 12 }}>
              {templatesQuery.isLoading && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: 8,
                    color: "var(--muted)",
                    fontSize: 12,
                  }}
                >
                  <span className="spinner" /> Chargement…
                </div>
              )}

              {templatesQuery.isError && (
                <div style={{ marginBottom: 8 }}>
                  <ErrorCard message={`Modèles illisibles : ${errorMessage(templatesQuery.error)}`} />
                </div>
              )}

              {templatesQuery.data && templatesQuery.data.data.length === 0 && (
                <Empty>Aucun modèle n&apos;est enregistré sur cette instance.</Empty>
              )}

              {templatesQuery.data?.data.map((template) => (
                <div key={template.key} className="card" style={{ padding: "10px 12px", marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="eyebrow">{template.category}</div>
                      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 1 }}>{template.name}</div>
                      <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 2 }}>{template.description}</div>
                      <div className="mono" style={{ color: "var(--faint)", fontSize: 11, marginTop: 4 }}>
                        {template.steps} étape{template.steps > 1 ? "s" : ""} · {template.key}
                      </div>
                    </div>
                    <button
                      className="btn sm primary"
                      disabled={instantiateMutation.isPending}
                      onClick={() => instantiateMutation.mutate(template.key)}
                    >
                      {instantiateMutation.isPending ? "…" : "Utiliser"}
                    </button>
                  </div>
                </div>
              ))}

              {instantiateMutation.isError && (
                <div style={{ marginTop: 8 }}>
                  <ErrorCard message={`Instanciation impossible : ${errorMessage(instantiateMutation.error)}`} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
