import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Ellipsis, Plus, Search } from "lucide-react";
import { schedulesApi, workflowsApi, type Schedule } from "../lib/api";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

interface FormState {
  name: string;
  description: string;
  cron: string;
  workflowId: string;
  active: boolean;
}

const EMPTY_FORM: FormState = {
  name: "",
  description: "",
  cron: "",
  workflowId: "",
  active: true,
};

const LABEL: CSSProperties = { display: "block", marginBottom: 5 };
const FIELD: CSSProperties = { marginBottom: 12 };

function railInk(schedule: Schedule): string {
  if (schedule.last_error) return "var(--brick)";
  if (schedule.is_active) return "var(--ok)";
  return "var(--rule-strong)";
}

function SkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div style={{ padding: "16px 16px 6px", display: "flex", flexDirection: "column", gap: 10 }}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="skeleton"
          style={{ height: 12, width: index % 2 === 0 ? "72%" : "48%" }}
        />
      ))}
    </div>
  );
}

interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

function ActionMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [pos]);

  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        className="btn sm ghost"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={pos !== null}
        onClick={(event) => {
          if (pos) {
            setPos(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setPos({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
        }}
        style={{ width: 28, padding: 0 }}
      >
        <Ellipsis size={14} />
      </button>
      {pos && (
        <>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div
            role="menu"
            className="card-raised anim-pop"
            style={{
              position: "fixed",
              top: pos.top,
              right: pos.right,
              zIndex: 50,
              minWidth: 150,
              padding: 4,
              display: "flex",
              flexDirection: "column",
              gap: 1,
            }}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="btn ghost sm"
                disabled={item.disabled}
                onClick={() => {
                  setPos(null);
                  item.onSelect();
                }}
                style={{
                  justifyContent: "flex-start",
                  width: "100%",
                  color: item.danger ? "var(--brick)" : "var(--paper)",
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  );
}

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      style={{
        width: 30,
        height: 16,
        padding: 2,
        borderRadius: "var(--r-pill)",
        border: `1px solid ${checked ? "transparent" : "var(--rule-strong)"}`,
        background: checked ? "var(--ok)" : "var(--raised)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: checked ? "flex-end" : "flex-start",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.5 : 1,
        transition: "background var(--fast) var(--ease)",
      }}
    >
      <span
        style={{
          width: 10,
          height: 10,
          borderRadius: "var(--r-pill)",
          background: checked ? "var(--ground)" : "var(--faint)",
          transition: "background var(--fast) var(--ease)",
        }}
      />
    </button>
  );
}

export default function Schedules() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const schedules = useQuery({
    queryKey: ["schedules"],
    queryFn: () => schedulesApi.list(),
  });

  const workflows = useQuery({
    queryKey: ["workflows"],
    queryFn: () => workflowsApi.list(),
  });

  const save = useMutation({
    mutationFn: (payload: {
      id: number | null;
      data: {
        name: string;
        workflow_id: number;
        cron_expression: string;
        description: string | null;
        is_active: boolean;
      };
    }) =>
      payload.id === null
        ? schedulesApi.create(payload.data)
        : schedulesApi.update(payload.id, payload.data),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      setModalOpen(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      setFormError(null);
    },
  });

  const toggle = useMutation({
    mutationFn: (schedule: Schedule) =>
      schedulesApi.update(schedule.id, { is_active: !schedule.is_active }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => schedulesApi.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
    },
  });

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    setFormError(null);
    save.reset();
  };

  const openNew = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    save.reset();
    setModalOpen(true);
  };

  const openEdit = (schedule: Schedule) => {
    setEditing(schedule);
    setForm({
      name: schedule.name,
      description: schedule.description ?? "",
      cron: schedule.cron_expression,
      workflowId: String(schedule.workflow_id),
      active: schedule.is_active,
    });
    setFormError(null);
    save.reset();
    setModalOpen(true);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const name = form.name.trim();
    const cron = form.cron.trim();

    if (name === "") {
      setFormError("Le nom est requis.");
      return;
    }
    if (form.workflowId === "") {
      setFormError("Choisissez un workflow à planifier.");
      return;
    }
    if (cron === "") {
      setFormError("L’expression cron est requise.");
      return;
    }

    const fields = cron.split(/\s+/);
    if (fields.length < 5 || fields.length > 6) {
      setFormError(
        "Expression cron invalide : 5 champs attendus (minute heure jour mois jour_semaine), ex. « */5 * * * * »."
      );
      return;
    }

    setFormError(null);
    save.mutate({
      id: editing ? editing.id : null,
      data: {
        name,
        workflow_id: Number(form.workflowId),
        cron_expression: cron,
        description: form.description.trim() || null,
        is_active: form.active,
      },
    });
  };

  const rows = schedules.data?.data ?? [];
  const workflowName = (id: number): string =>
    workflows.data?.data.find((w) => w.id === id)?.name ?? `workflow #${id}`;

  const needle = search.trim().toLowerCase();
  const filtered =
    needle === ""
      ? rows
      : rows.filter(
          (s) =>
            s.name.toLowerCase().includes(needle) ||
            s.cron_expression.toLowerCase().includes(needle) ||
            workflowName(s.workflow_id).toLowerCase().includes(needle)
        );

  const listError = toggle.error ?? remove.error;

  return (
    <div>
      <PageHeader
        eyebrow="03 — exploitation"
        title="Schedules"
        actions={
          <button className="btn primary" onClick={openNew}>
            <Plus size={14} />
            Nouveau schedule
          </button>
        }
      >
        Les tâches planifiées (cron) de ce workspace, et l’état de leur dernier passage.
      </PageHeader>

      {listError && (
        <div style={{ marginBottom: 12 }}>
          <ErrorCard message={listError.message} />
        </div>
      )}

      <div className="card" style={{ marginBottom: 14 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "8px 12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ position: "relative", flex: "0 1 300px", minWidth: 200 }}>
            <Search
              size={13}
              style={{
                position: "absolute",
                left: 10,
                top: 9,
                color: "var(--faint)",
                pointerEvents: "none",
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 30, height: 32 }}
              placeholder="Rechercher un schedule…"
              aria-label="Rechercher un schedule"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {schedules.data && (
            <span className="eyebrow" style={{ marginLeft: "auto" }}>
              {filtered.length} / {rows.length} schedule{rows.length > 1 ? "s" : ""}
            </span>
          )}
        </div>
      </div>

      {schedules.isError ? (
        <ErrorCard
          message={`Schedules illisibles : ${schedules.error?.message ?? "erreur inconnue"}`}
        />
      ) : (
        <div className="card">
          {schedules.isLoading && <SkeletonRows count={5} />}

          {!schedules.isLoading && rows.length === 0 && (
            <Empty>
              Aucun schedule. Un schedule lance un workflow à heure fixe, sans que personne ne
              clique.
            </Empty>
          )}

          {!schedules.isLoading && rows.length > 0 && filtered.length === 0 && (
            <Empty>Aucun schedule ne correspond à « {search.trim()} ».</Empty>
          )}

          {filtered.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Cron</th>
                    <th>Workflow</th>
                    <th>Dernier passage</th>
                    <th>État</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const toggling = toggle.isPending && toggle.variables?.id === s.id;
                    const removing = remove.isPending && remove.variables === s.id;
                    return (
                      <tr key={s.id}>
                        <td style={{ borderLeft: `2px solid ${railInk(s)}`, maxWidth: 340 }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{s.name}</div>
                          {s.description && (
                            <div style={{ color: "var(--muted)", fontSize: 11.5, marginTop: 3 }}>
                              {s.description}
                            </div>
                          )}
                          {s.last_error && (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "flex-start",
                                gap: 6,
                                marginTop: 5,
                              }}
                            >
                              <span className="pill brick">erreur</span>
                              <span
                                title={s.last_error}
                                style={{
                                  color: "var(--brick)",
                                  fontSize: 11.5,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  maxWidth: 250,
                                }}
                              >
                                {s.last_error}
                              </span>
                            </div>
                          )}
                        </td>
                        <td>
                          <code
                            className="mono"
                            style={{
                              fontSize: 11,
                              background: "var(--raised)",
                              border: "1px solid var(--rule)",
                              borderRadius: "var(--r-xs)",
                              padding: "2px 7px",
                              whiteSpace: "nowrap",
                              color: "var(--paper)",
                            }}
                          >
                            {s.cron_expression}
                          </code>
                        </td>
                        <td>
                          <Link to={`/workflows/${s.workflow_id}`} style={{ fontSize: 12.5 }}>
                            {workflowName(s.workflow_id)}
                          </Link>
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {s.last_run_at ? (
                            <>
                              <div className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
                                {fmtDate(s.last_run_at)}
                              </div>
                              <div style={{ fontSize: 11, color: "var(--faint)" }}>
                                {fmtRelative(s.last_run_at)}
                              </div>
                            </>
                          ) : (
                            <span style={{ color: "var(--faint)", fontSize: 11.5 }}>jamais</span>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Switch
                              checked={s.is_active}
                              disabled={toggling}
                              label={
                                s.is_active
                                  ? `Désactiver le schedule ${s.name}`
                                  : `Activer le schedule ${s.name}`
                              }
                              onChange={() => toggle.mutate(s)}
                            />
                            <span
                              className="mono"
                              style={{
                                fontSize: 10.5,
                                color: s.is_active ? "var(--ok)" : "var(--faint)",
                              }}
                            >
                              {s.is_active ? "actif" : "inactif"}
                            </span>
                          </div>
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 4,
                              alignItems: "center",
                            }}
                          >
                            <button className="btn sm" onClick={() => openEdit(s)}>
                              Modifier
                            </button>
                            <ActionMenu
                              label={`Autres actions pour le schedule ${s.name}`}
                              items={[
                                {
                                  label: s.is_active ? "Désactiver" : "Activer",
                                  disabled: toggling,
                                  onSelect: () => toggle.mutate(s),
                                },
                                {
                                  label: "Supprimer",
                                  danger: true,
                                  disabled: removing,
                                  onSelect: () => {
                                    if (window.confirm(`Supprimer le schedule « ${s.name} » ?`)) {
                                      remove.mutate(s.id);
                                    }
                                  },
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {modalOpen && (
        <div
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "color-mix(in srgb, var(--ground) 78%, transparent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            zIndex: 50,
          }}
        >
          <form
            className="card-raised anim-pop"
            role="dialog"
            aria-modal="true"
            aria-label={editing ? `Modifier ${editing.name}` : "Nouveau schedule"}
            onSubmit={submit}
            style={{ width: "100%", maxWidth: 480, padding: 18 }}
          >
            <div className="eyebrow">{editing ? "modifier" : "créer"}</div>
            <h2 className="display" style={{ fontSize: 21, marginTop: 3, marginBottom: 14 }}>
              {editing ? "Modifier le schedule" : "Nouveau schedule"}
            </h2>

            <div style={FIELD}>
              <label className="eyebrow" htmlFor="schedule-name" style={LABEL}>
                Nom
              </label>
              <input
                id="schedule-name"
                className="input"
                placeholder="Rapport quotidien"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </div>

            <div style={FIELD}>
              <label className="eyebrow" htmlFor="schedule-workflow" style={LABEL}>
                Workflow
              </label>
              <select
                id="schedule-workflow"
                className="input"
                value={form.workflowId}
                onChange={(e) => setForm({ ...form, workflowId: e.target.value })}
              >
                <option value="">Sélectionner un workflow…</option>
                {(workflows.data?.data ?? []).map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.name}
                  </option>
                ))}
              </select>
              {workflows.isLoading && (
                <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 3 }}>
                  Chargement des workflows…
                </div>
              )}
              {workflows.isError && (
                <div style={{ color: "var(--brick)", fontSize: 11, marginTop: 3 }}>
                  Workflows illisibles : {workflows.error?.message ?? "erreur inconnue"}
                </div>
              )}
            </div>

            <div style={FIELD}>
              <label className="eyebrow" htmlFor="schedule-cron" style={LABEL}>
                Expression cron
              </label>
              <input
                id="schedule-cron"
                className="input"
                placeholder="*/5 * * * *"
                spellCheck={false}
                value={form.cron}
                onChange={(e) => setForm({ ...form, cron: e.target.value })}
              />
              <div style={{ color: "var(--faint)", fontSize: 11, marginTop: 3 }}>
                minute heure jour mois jour_semaine — ex. « 0 6 * * 1 » pour chaque lundi à 6 h.
              </div>
            </div>

            <div style={FIELD}>
              <label className="eyebrow" htmlFor="schedule-description" style={LABEL}>
                Description
              </label>
              <textarea
                id="schedule-description"
                className="input"
                style={{ minHeight: 56 }}
                placeholder="Optionnelle"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                marginBottom: 14,
                color: "var(--muted)",
              }}
            >
              <input
                type="checkbox"
                style={{ accentColor: "var(--signal)", width: 14, height: 14 }}
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Actif — le scheduler la prend en compte
            </label>

            {(formError || save.isError) && (
              <div style={{ marginBottom: 12 }}>
                <ErrorCard
                  message={formError ?? save.error?.message ?? "L’enregistrement a échoué."}
                />
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="btn ghost"
                onClick={closeModal}
                disabled={save.isPending}
              >
                Annuler
              </button>
              <button type="submit" className="btn primary" disabled={save.isPending}>
                {save.isPending ? "Enregistrement…" : editing ? "Enregistrer" : "Créer"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
