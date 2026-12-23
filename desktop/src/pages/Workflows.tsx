import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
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

/** The 2px rule on the left edge of a row: the workflow's state, read down the column. */
const STATUS_RULE: Record<WorkflowStatus, string> = {
  draft: "var(--idle)",
  active: "var(--ok)",
  paused: "var(--ochre)",
  archived: "var(--rule-strong)",
};

const STATUS_OPTIONS: { value: "all" | WorkflowStatus; label: string }[] = [
  { value: "all", label: "Tous les statuts" },
  { value: "draft", label: "Brouillons" },
  { value: "active", label: "Actifs" },
  { value: "paused", label: "En pause" },
  { value: "archived", label: "Archivés" },
];

/** The scrim of a dialog: the ground, darkened, never a hardcoded colour. */
const OVERLAY: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "color-mix(in srgb, var(--ground) 78%, transparent)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 24,
  zIndex: 60,
};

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

/** Escape closes a dialog — the same gesture everywhere in the app. */
function useEscape(active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, onClose]);
}

function Tile({
  label,
  value,
  hint,
  dot,
  loading,
}: {
  label: string;
  value: string;
  hint?: string;
  dot?: "ok" | "brick" | "idle";
  loading?: boolean;
}) {
  const dotColor = dot === "ok" ? "var(--ok)" : dot === "brick" ? "var(--brick)" : "var(--idle)";
  return (
    <div className="card" style={{ padding: "14px 16px 13px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="eyebrow">{label}</span>
        {dot && !loading && (
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: dotColor,
              boxShadow: dot === "ok" ? "0 0 0 3px var(--ok-soft)" : undefined,
              animation: dot === "ok" ? "skeletonPulse 2.4s ease-in-out infinite" : undefined,
            }}
          />
        )}
      </div>
      {loading ? (
        <div className="skeleton" style={{ height: 25, width: 56, marginTop: 7 }} />
      ) : (
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 25,
            letterSpacing: "-0.03em",
            marginTop: 7,
            lineHeight: 1.15,
            color: "var(--paper)",
          }}
        >
          {value}
        </div>
      )}
      {hint && <div style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

/** Blocks, not a spinner: the table's own grid, breathing. */
function TableSkeleton({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div style={{ padding: "14px 14px", display: "grid", gap: 14 }}>
      {Array.from({ length: rows }).map((_, row) => (
        <div
          key={row}
          style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 16, alignItems: "center" }}
        >
          <div className="skeleton" style={{ height: 14, width: "72%" }} />
          {Array.from({ length: cols - 1 }).map((__, col) => (
            <div key={col} className="skeleton" style={{ height: 11, width: col === 0 ? 64 : "46%" }} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Notice({
  kind,
  text,
  onClose,
}: {
  kind: "ok" | "brick";
  text: string;
  onClose: () => void;
}) {
  return (
    <div
      role={kind === "brick" ? "alert" : "status"}
      style={{
        marginBottom: 12,
        padding: "9px 12px",
        borderRadius: "var(--r-sm)",
        border: "1px solid var(--rule-strong)",
        background: kind === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
        color: kind === "brick" ? "var(--brick)" : "var(--ok)",
        fontSize: 12.5,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 12,
      }}
    >
      <span style={{ wordBreak: "break-word" }}>{text}</span>
      <button className="btn ghost sm" onClick={onClose} style={{ flexShrink: 0 }}>
        Fermer
      </button>
    </div>
  );
}

type MenuItem = {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  title?: string;
  danger?: boolean;
  checked?: boolean;
};

/**
 * The row's secondary actions, behind one glyph.
 *
 * The panel is portalled and positioned from the trigger's rectangle: a
 * dropdown inside `.card` (overflow: hidden) would be clipped by the table.
 */
function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || triggerRef.current?.contains(target))) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimated = items.length * 28 + 12;
    const below = window.innerHeight - rect.bottom;
    setPos({
      top: below >= estimated + 8 ? rect.bottom + 6 : Math.max(10, rect.top - estimated - 6),
      right: Math.max(10, window.innerWidth - rect.right),
    });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn ghost sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
        style={{
          width: 28,
          padding: 0,
          flexShrink: 0,
          fontSize: 14,
          lineHeight: 1,
          color: open ? "var(--paper)" : "var(--muted)",
        }}
      >
        …
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            className="card-raised anim-pop"
            style={{
              position: "fixed",
              top: pos.top,
              right: pos.right,
              zIndex: 80,
              minWidth: 196,
              padding: 4,
              boxShadow: "var(--shadow-pop)",
            }}
          >
            {items.map((item, index) => (
              <Fragment key={item.label}>
                {item.danger && index > 0 && <hr className="hairline" style={{ margin: "4px 2px" }} />}
                <button
                  type="button"
                  role="menuitem"
                  className="btn ghost sm"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  style={{
                    width: "100%",
                    padding: "0 9px",
                    justifyContent: "flex-start",
                    textAlign: "left",
                    fontSize: 12.5,
                    fontWeight: 450,
                    color: item.checked
                      ? "var(--signal)"
                      : item.danger
                        ? "var(--brick)"
                        : "var(--paper)",
                  }}
                >
                  {item.checked ? `✓ ${item.label}` : item.label}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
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

  useEscape(showCreate, () => setShowCreate(false));
  useEscape(showTemplates, () => setShowTemplates(false));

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

  const statsLoading = workflowsQuery.isLoading;
  const statsReady = workflowsQuery.data !== undefined;
  const statValue = (value: number): string => (statsReady ? String(value) : "—");

  return (
    <div>
      <PageHeader
        eyebrow="02 — atelier"
        title="Workflows"
        actions={
          <>
            <button
              className="btn ghost"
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
        Chaque ligne est un workflow, le filet de gauche dit son état. Ouvrir mène au détail ; le reste
        des actions vit dans « … ».
      </PageHeader>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={(event) => void onImportFile(event)}
      />

      {notice && <Notice kind={notice.kind} text={notice.text} onClose={() => setNotice(null)} />}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <Tile
          label="Workflows"
          value={statValue(counts.total)}
          hint="dans cet espace"
          loading={statsLoading}
        />
        <Tile
          label="Actifs"
          value={statValue(counts.active)}
          hint="déployés"
          dot={counts.active > 0 ? "ok" : "idle"}
          loading={statsLoading}
        />
        <Tile
          label="Brouillons"
          value={statValue(counts.draft)}
          hint="pas encore déployés"
          loading={statsLoading}
        />
        <Tile
          label="Archivés"
          value={statValue(counts.archived)}
          hint="hors service"
          loading={statsLoading}
        />
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px 10px",
            padding: "8px 10px",
          }}
        >
          <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
            <Search
              size={12}
              style={{ position: "absolute", left: 10, top: 11, color: "var(--faint)", pointerEvents: "none" }}
            />
            <input
              className="input"
              style={{ paddingLeft: 28 }}
              placeholder="Rechercher par nom, description ou tag…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Rechercher un workflow"
            />
          </div>
          <select
            className="input"
            style={{ width: 176 }}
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
        </div>
        <hr className="hairline" />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 12px" }}>
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--faint)" }}>
            {workflowsQuery.data
              ? `${filtered.length} / ${all.length} workflow${all.length > 1 ? "s" : ""}`
              : "—"}
          </span>
          {workflowsQuery.isFetching && <span className="eyebrow">actualisation…</span>}
          <button
            className="btn ghost sm"
            style={{ marginLeft: "auto" }}
            onClick={() => void workflowsQuery.refetch()}
            disabled={workflowsQuery.isFetching}
            title="Relire la liste"
          >
            <RefreshCw size={12} /> Rafraîchir
          </button>
        </div>
      </div>

      <div className="card">
        {workflowsQuery.isError && (
          <div style={{ padding: 12 }}>
            <ErrorCard message={`Workflows illisibles : ${errorMessage(workflowsQuery.error)}`} />
            <button className="btn sm" style={{ marginTop: 10 }} onClick={() => void workflowsQuery.refetch()}>
              Réessayer
            </button>
          </div>
        )}

        {workflowsQuery.isLoading && <TableSkeleton rows={4} cols={4} />}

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
                  <td style={{ borderLeft: `2px solid ${STATUS_RULE[workflow.status]}` }}>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
                      <Link to={`/workflows/${workflow.id}`} style={{ fontWeight: 600 }}>
                        {workflow.name}
                      </Link>
                      <span className="mono" style={{ color: "var(--faint)", fontSize: 10.5 }}>
                        #{workflow.id}
                      </span>
                    </div>
                    {workflow.description && (
                      <div
                        style={{
                          color: "var(--muted)",
                          fontSize: 12,
                          marginTop: 2,
                          maxWidth: 560,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {workflow.description}
                      </div>
                    )}
                    {(workflow.tags ?? []).length > 0 && (
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 5 }}>
                        {(workflow.tags ?? []).map((tag) => (
                          <span
                            key={tag}
                            className="pill idle"
                            style={{ textTransform: "none", letterSpacing: 0 }}
                          >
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
                  <td
                    style={{ color: "var(--faint)", whiteSpace: "nowrap" }}
                    title={fmtDate(workflow.updated_at)}
                  >
                    {fmtRelative(workflow.updated_at)}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <div
                      style={{
                        display: "inline-flex",
                        gap: 4,
                        alignItems: "center",
                        justifyContent: "flex-end",
                      }}
                    >
                      <Link
                        className="btn sm"
                        to={`/workflows/${workflow.id}`}
                        title={`Ouvrir « ${workflow.name} »`}
                      >
                        Ouvrir
                      </Link>
                      <RowMenu
                        label={`Plus d'actions pour ${workflow.name}`}
                        items={[
                          {
                            label: "Ouvrir dans le builder",
                            onSelect: () => navigate(`/workflows/${workflow.id}/build`),
                            title: "Éditer le graphe dans le builder",
                          },
                          {
                            label: "Lancer une exécution",
                            onSelect: () => runMutation.mutate(workflow.id),
                            disabled: runMutation.isPending,
                            title: "Lancer une exécution manuelle",
                          },
                          {
                            label: "Dupliquer",
                            onSelect: () => cloneMutation.mutate(workflow.id),
                            disabled: cloneMutation.isPending,
                            title: "Dupliquer ce workflow",
                          },
                          {
                            label: exportingId === workflow.id ? "Export en cours…" : "Exporter en JSON",
                            onSelect: () => void downloadExport(workflow),
                            disabled: exportingId === workflow.id,
                            title: "Télécharger le workflow en JSON",
                          },
                          {
                            label: "Archiver",
                            danger: true,
                            onSelect: () => {
                              if (window.confirm(`Archiver « ${workflow.name} » ?`)) {
                                archiveMutation.mutate(workflow.id);
                              }
                            },
                            disabled:
                              !isAdmin || archiveMutation.isPending || workflow.status === "archived",
                            title: !isAdmin
                              ? "Réservé aux administrateurs"
                              : workflow.status === "archived"
                                ? "Déjà archivé"
                                : "Archiver ce workflow",
                          },
                        ]}
                      />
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
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowCreate(false);
          }}
          style={OVERLAY}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Nouveau workflow"
            className="card-raised anim-pop"
            onSubmit={submitCreate}
            style={{ width: "100%", maxWidth: 460, padding: 18, boxShadow: "var(--shadow-pop)" }}
          >
            <div className="eyebrow">Nouveau workflow</div>
            <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em", marginTop: 2, marginBottom: 14 }}>
              Créer un workflow vide
            </h2>

            <label className="eyebrow" htmlFor="wf-name" style={{ display: "block", marginBottom: 5 }}>
              Nom
            </label>
            <input
              id="wf-name"
              className="input"
              style={{ marginBottom: 12 }}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Relance des factures"
              autoFocus
              required
            />

            <label className="eyebrow" htmlFor="wf-description" style={{ display: "block", marginBottom: 5 }}>
              Description
            </label>
            <textarea
              id="wf-description"
              className="input"
              style={{ marginBottom: 12, minHeight: 70 }}
              value={newDescription}
              onChange={(event) => setNewDescription(event.target.value)}
              placeholder="Ce que fait ce workflow, en une phrase."
            />

            {createMutation.isError && (
              <div style={{ marginBottom: 12 }}>
                <ErrorCard message={`Création impossible : ${errorMessage(createMutation.error)}`} />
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
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowTemplates(false);
          }}
          style={OVERLAY}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Modèles de workflow"
            className="card-raised anim-pop"
            style={{
              width: "100%",
              maxWidth: 640,
              maxHeight: "82vh",
              display: "flex",
              flexDirection: "column",
              boxShadow: "var(--shadow-pop)",
            }}
          >
            <div
              style={{
                padding: "14px 16px 12px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <div>
                <div className="eyebrow">Modèles</div>
                <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em", marginTop: 2 }}>
                  Partir d&apos;un modèle
                </h2>
              </div>
              <button className="btn ghost sm" onClick={() => setShowTemplates(false)}>
                Fermer
              </button>
            </div>
            <hr className="hairline" />
            <div style={{ overflowY: "auto", padding: 12 }}>
              {templatesQuery.isLoading && (
                <div>
                  {[0, 1, 2].map((row) => (
                    <div key={row} className="card" style={{ padding: "12px 14px", marginBottom: 8 }}>
                      <div className="skeleton" style={{ height: 10, width: 72 }} />
                      <div className="skeleton" style={{ height: 14, width: 170, marginTop: 8 }} />
                      <div className="skeleton" style={{ height: 11, width: "78%", marginTop: 8 }} />
                    </div>
                  ))}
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
                <div key={template.key} className="card" style={{ padding: "11px 13px", marginBottom: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      alignItems: "flex-start",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <LayoutTemplate size={11} /> {template.category}
                      </div>
                      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 3 }}>{template.name}</div>
                      <div style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 3 }}>
                        {template.description}
                      </div>
                      <div className="mono" style={{ color: "var(--faint)", fontSize: 10.5, marginTop: 6 }}>
                        {template.steps} étape{template.steps > 1 ? "s" : ""} · {template.key}
                      </div>
                    </div>
                    <button
                      className="btn sm"
                      disabled={instantiateMutation.isPending}
                      onClick={() => instantiateMutation.mutate(template.key)}
                      title={`Instancier le modèle « ${template.name} »`}
                    >
                      {instantiateMutation.isPending ? "…" : "Utiliser"}
                    </button>
                  </div>
                </div>
              ))}

              {instantiateMutation.isError && (
                <div style={{ marginTop: 8 }}>
                  <ErrorCard
                    message={`Instanciation impossible : ${errorMessage(instantiateMutation.error)}`}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
