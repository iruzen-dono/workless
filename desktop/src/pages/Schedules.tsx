import { useState, type CSSProperties, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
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

const LABEL: CSSProperties = { display: "block", marginBottom: 4 };
const FIELD: CSSProperties = { marginBottom: 10 };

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

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <input
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="Rechercher un schedule…"
          aria-label="Rechercher un schedule"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {schedules.data && (
          <span className="eyebrow">
            {filtered.length} / {rows.length} schedule{rows.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {schedules.isError ? (
        <ErrorCard message={`Schedules illisibles : ${schedules.error?.message ?? "erreur inconnue"}`} />
      ) : (
        <div className="card">
          {schedules.isLoading && <Empty>Chargement…</Empty>}

          {!schedules.isLoading && rows.length === 0 && (
            <Empty>
              Aucun schedule. Un schedule lance un workflow à heure fixe, sans que personne ne clique.
            </Empty>
          )}

          {!schedules.isLoading && rows.length > 0 && filtered.length === 0 && (
            <Empty>Aucun schedule ne correspond à « {search.trim()} ».</Empty>
          )}

          {filtered.length > 0 && (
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
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{s.name}</div>
                      {s.description && (
                        <div style={{ color: "var(--muted)", fontSize: 11, marginTop: 2 }}>
                          {s.description}
                        </div>
                      )}
                      {s.last_error && (
                        <div style={{ color: "var(--brick)", fontSize: 11, marginTop: 2 }}>
                          {s.last_error}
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
                          padding: "1px 5px",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {s.cron_expression}
                      </code>
                    </td>
                    <td>
                      <Link to={`/workflows/${s.workflow_id}`}>{workflowName(s.workflow_id)}</Link>
                    </td>
                    <td style={{ color: "var(--faint)", whiteSpace: "nowrap" }}>
                      {s.last_run_at ? (
                        <>
                          {fmtDate(s.last_run_at)}
                          <div style={{ fontSize: 11 }}>{fmtRelative(s.last_run_at)}</div>
                        </>
                      ) : (
                        "jamais"
                      )}
                    </td>
                    <td>
                      <span className={`pill ${s.is_active ? "ok" : "idle"}`}>
                        {s.is_active ? "actif" : "inactif"}
                      </span>
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        className="btn sm"
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate(s)}
                      >
                        {toggle.isPending && toggle.variables?.id === s.id
                          ? "…"
                          : s.is_active
                            ? "Désactiver"
                            : "Activer"}
                      </button>{" "}
                      <button className="btn sm" onClick={() => openEdit(s)}>
                        Modifier
                      </button>{" "}
                      <button
                        className="btn sm danger"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm(`Supprimer le schedule « ${s.name} » ?`)) {
                            remove.mutate(s.id);
                          }
                        }}
                      >
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
            background: "rgba(27, 26, 21, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            zIndex: 50,
          }}
        >
          <form
            className="card-raised"
            role="dialog"
            aria-modal="true"
            aria-label={editing ? `Modifier ${editing.name}` : "Nouveau schedule"}
            onSubmit={submit}
            style={{ width: "100%", maxWidth: 480, padding: 16 }}
          >
            <div className="eyebrow">{editing ? "Modifier" : "Créer"}</div>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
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
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Actif — le scheduler la prend en compte
            </label>

            {(formError || save.isError) && (
              <div style={{ marginBottom: 10 }}>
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
