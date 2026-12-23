import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { integrationsApi } from "../lib/api";
import type { Integration } from "../lib/types";
import { getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtRelative } from "../lib/format";

/** The endpoint adds `used_by_step_types`; the shared type does not know it yet. */
type IntegrationRow = Integration & { used_by_step_types?: string[] };

interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "password";
  required?: boolean;
  placeholder?: string;
}

interface IntegrationDef {
  type: string;
  label: string;
  description: string;
  fields: FieldDef[];
}

// Keys mirror the server's connect-time schemas: an unknown key is a 422, and a
// missing required one is too, so the form asks exactly for what the API accepts.
const DEFS: IntegrationDef[] = [
  {
    type: "slack",
    label: "Slack",
    description: "Messages dans un canal via webhook entrant.",
    fields: [
      {
        key: "webhook_url",
        label: "Webhook URL",
        required: true,
        placeholder: "https://hooks.slack.com/services/…",
      },
    ],
  },
  {
    type: "discord",
    label: "Discord",
    description: "Messages dans un salon via webhook.",
    fields: [
      {
        key: "webhook_url",
        label: "Webhook URL",
        required: true,
        placeholder: "https://discord.com/api/webhooks/…",
      },
    ],
  },
  {
    type: "telegram",
    label: "Telegram",
    description: "Messages envoyés par un bot.",
    fields: [
      { key: "bot_token", label: "Token du bot", type: "password", required: true },
      { key: "chat_id", label: "Chat ID", required: true, placeholder: "@canal ou -123456" },
    ],
  },
  {
    type: "smtp",
    label: "Email (SMTP)",
    description: "Serveur d'envoi des étapes email et email_send.",
    fields: [
      { key: "host", label: "Hôte", required: true, placeholder: "smtp.example.com" },
      { key: "port", label: "Port", placeholder: "587" },
      { key: "username", label: "Utilisateur", placeholder: "user@example.com" },
      { key: "password", label: "Mot de passe", type: "password" },
      { key: "encryption", label: "Chiffrement", placeholder: "tls" },
      { key: "from_address", label: "Adresse d'expédition", placeholder: "no-reply@example.com" },
      { key: "from_name", label: "Nom d'expédition", placeholder: "Workless" },
    ],
  },
  {
    type: "imap",
    label: "Email (IMAP, lecture)",
    description: "Boîte lue par mail_list et mail_fetch.",
    fields: [
      { key: "host", label: "Hôte", required: true, placeholder: "imap.example.com" },
      { key: "port", label: "Port", placeholder: "993" },
      { key: "username", label: "Utilisateur", required: true, placeholder: "user@example.com" },
      { key: "password", label: "Mot de passe", type: "password", required: true },
      { key: "encryption", label: "Chiffrement", placeholder: "ssl" },
      { key: "validate_cert", label: "Vérifier le certificat", placeholder: "true" },
    ],
  },
  {
    type: "openai",
    label: "OpenAI",
    description: "Clé API pour les étapes ai dont le fournisseur est openai.",
    fields: [{ key: "api_key", label: "Clé API", type: "password", required: true }],
  },
  {
    type: "anthropic",
    label: "Anthropic",
    description: "Clé API pour les étapes ai dont le fournisseur est anthropic.",
    fields: [{ key: "api_key", label: "Clé API", type: "password", required: true }],
  },
];

export default function Integrations() {
  const qc = useQueryClient();
  const role = getUser()?.role;
  // Connecting is admin-only on the server; only hide the buttons when the
  // session positively says "member", never when the role is unknown.
  const knownMember = role != null && role !== "admin";

  const [openType, setOpenType] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [customType, setCustomType] = useState("");
  const [customToken, setCustomToken] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ["integrations"],
    queryFn: () => integrationsApi.list(),
  });

  const rows: IntegrationRow[] = list.data?.data ?? [];
  const orphans = rows.filter((row) => !DEFS.some((def) => def.type === row.type));

  const connect = useMutation({
    mutationFn: ({ type, config }: { type: string; config: Record<string, string> }) =>
      integrationsApi.connect(type, config),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["integrations"] });
      setOpenType(null);
      setForm({});
      setFormError(null);
    },
    onError: (err) => setFormError(err.message),
  });

  const connectCustom = useMutation({
    mutationFn: ({ type, token }: { type: string; token: string }) =>
      integrationsApi.connect(type, { token }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["integrations"] });
      setCustomType("");
      setCustomToken("");
      setCustomError(null);
    },
    onError: (err) => setCustomError(err.message),
  });

  const toggle = (type: string) => {
    setFormError(null);
    setForm({});
    setOpenType((current) => (current === type ? null : type));
  };

  const submitDef = (event: FormEvent<HTMLFormElement>, def: IntegrationDef) => {
    event.preventDefault();
    const config: Record<string, string> = {};

    for (const field of def.fields) {
      const value = (form[field.key] ?? "").trim();
      if (field.required && value === "") {
        setFormError(`Le champ « ${field.label} » est requis.`);
        return;
      }
      if (value !== "") config[field.key] = value;
    }

    setFormError(null);
    connect.mutate({ type: def.type, config });
  };

  const submitCustom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const type = customType.trim().toLowerCase();
    const token = customToken.trim();

    if (!/^[a-z0-9][a-z0-9_-]*$/.test(type)) {
      setCustomError("Nom de type invalide : lettres minuscules, chiffres, - ou _ uniquement.");
      return;
    }
    if (DEFS.some((def) => def.type === type)) {
      setCustomError("Ce type figure ci-dessus : utilise sa carte pour le configurer.");
      return;
    }
    if (token === "") {
      setCustomError("Un jeton est requis.");
      return;
    }

    setCustomError(null);
    connectCustom.mutate({ type, token });
  };

  return (
    <div>
      <PageHeader
        eyebrow="04 — réglages"
        title="Intégrations"
        actions={
          <button
            className="btn sm"
            type="button"
            onClick={() => void list.refetch()}
            disabled={list.isFetching}
          >
            {list.isFetching ? "Lecture…" : "Rafraîchir"}
          </button>
        }
      >
        Les services que les étapes peuvent appeler — un identifiant par type et par workspace.
      </PageHeader>

      {knownMember && (
        <div
          style={{
            marginBottom: 12,
            padding: "7px 9px",
            border: "1px solid var(--ochre)",
            background: "var(--ochre-soft)",
            color: "var(--ochre)",
            fontSize: 12,
          }}
        >
          Lecture seule : connecter ou reconfigurer un identifiant demande le rôle administrateur
          du workspace.
        </div>
      )}

      {list.isError && (
        <ErrorCard message={`Intégrations illisibles : ${(list.error as Error).message}`} />
      )}

      {list.isLoading && (
        <div className="card">
          <Empty>Chargement…</Empty>
        </div>
      )}

      {list.data && (
        <>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              marginBottom: 6,
            }}
          >
            <h2 style={{ fontSize: 14, fontWeight: 600 }}>Services</h2>
            <span className="eyebrow">
              {rows.length} connecté{rows.length === 1 ? "" : "s"}
            </span>
          </div>

          {rows.length === 0 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <Empty>
                Aucun identifiant connecté pour l&apos;instant — un service se connecte ci-dessous,
                puis ses étapes le lisent sans redemander les secrets.
              </Empty>
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
              gap: 12,
              alignItems: "start",
            }}
          >
            {DEFS.map((def) => {
              const row = rows.find((candidate) => candidate.type === def.type);
              const open = openType === def.type;
              const usedBy = row?.used_by_step_types;

              return (
                <div
                  key={def.type}
                  className="card"
                  style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13 }}>{def.label}</strong>
                        <span
                          className="eyebrow"
                          style={{ textTransform: "none", letterSpacing: 0 }}
                        >
                          {def.type}
                        </span>
                      </div>
                      <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 2 }}>
                        {def.description}
                      </p>
                    </div>
                    {row ? <span className="pill ok">connecté</span> : <span className="pill idle">non connecté</span>}
                  </div>

                  {row && (
                    <div
                      style={{
                        fontSize: 11,
                        color:
                          usedBy && usedBy.length === 0 ? "var(--ochre)" : "var(--faint)",
                      }}
                    >
                      connecté {fmtRelative(row.created_at)}
                      {usedBy === undefined
                        ? ""
                        : usedBy.length > 0
                          ? ` · lu par ${usedBy.join(", ")}`
                          : " · aucun runner ne lit ce type — vérifie le nom"}
                    </div>
                  )}

                  <div style={{ marginTop: "auto" }}>
                    <button
                      className={row ? "btn sm" : "btn sm primary"}
                      type="button"
                      disabled={knownMember}
                      title={
                        knownMember ? "Réservé aux administrateurs du workspace" : undefined
                      }
                      onClick={() => toggle(def.type)}
                    >
                      {row ? "Reconfigurer" : "Connecter"}
                    </button>
                  </div>

                  {open && (
                    <form
                      onSubmit={(event) => submitDef(event, def)}
                      style={{
                        borderTop: "1px solid var(--rule)",
                        paddingTop: 10,
                        marginTop: 2,
                      }}
                    >
                      {def.fields.map((field) => (
                        <div key={field.key} style={{ marginBottom: 8 }}>
                          <label className="eyebrow" htmlFor={`int-${def.type}-${field.key}`}>
                            {field.label}
                            {field.required ? " *" : ""}
                          </label>
                          <input
                            id={`int-${def.type}-${field.key}`}
                            className="input"
                            style={{ marginTop: 3 }}
                            type={field.type ?? "text"}
                            value={form[field.key] ?? ""}
                            placeholder={field.placeholder}
                            autoComplete="off"
                            disabled={knownMember}
                            onChange={(event) =>
                              setForm((prev) => ({ ...prev, [field.key]: event.target.value }))
                            }
                          />
                        </div>
                      ))}

                      {formError && (
                        <div
                          role="alert"
                          style={{ color: "var(--brick)", fontSize: 12, marginBottom: 8 }}
                        >
                          {formError}
                        </div>
                      )}

                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="btn sm primary"
                          type="submit"
                          disabled={connect.isPending || knownMember}
                        >
                          {connect.isPending ? "Connexion…" : "Enregistrer"}
                        </button>
                        <button
                          className="btn sm ghost"
                          type="button"
                          onClick={() => {
                            setOpenType(null);
                            setForm({});
                            setFormError(null);
                          }}
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 16,
              marginTop: 18,
              alignItems: "start",
            }}
          >
            <div>
              <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Jeton nommé</h2>
              <form className="card" onSubmit={submitCustom} style={{ padding: "12px 14px" }}>
                <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 10 }}>
                  Un identifiant libre, appelé par nom depuis une étape (clé <code>integration</code>{" "}
                  de sa config). Le jeton part en en-tête <code>Authorization: Bearer</code>.
                </p>

                <label className="eyebrow" htmlFor="custom-type">
                  Nom du type
                </label>
                <input
                  id="custom-type"
                  className="input"
                  style={{ marginTop: 3, marginBottom: 8 }}
                  value={customType}
                  onChange={(event) => setCustomType(event.target.value)}
                  placeholder="github"
                  autoComplete="off"
                  disabled={knownMember}
                />

                <label className="eyebrow" htmlFor="custom-token">
                  Jeton
                </label>
                <input
                  id="custom-token"
                  className="input"
                  style={{ marginTop: 3, marginBottom: 10 }}
                  type="password"
                  value={customToken}
                  onChange={(event) => setCustomToken(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="off"
                  disabled={knownMember}
                />

                {customError && (
                  <div role="alert" style={{ color: "var(--brick)", fontSize: 12, marginBottom: 8 }}>
                    {customError}
                  </div>
                )}

                <button
                  className="btn sm primary"
                  type="submit"
                  disabled={connectCustom.isPending || knownMember}
                >
                  {connectCustom.isPending ? "Connexion…" : "Connecter"}
                </button>
              </form>
            </div>

            <div>
              <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                Autres identifiants
              </h2>
              <div className="card">
                {orphans.length === 0 ? (
                  <Empty>Aucun identifiant hors de la liste.</Empty>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Lu par</th>
                        <th>Connecté</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orphans.map((row) => (
                        <tr key={row.id}>
                          <td className="mono">{row.type}</td>
                          <td>
                            {row.used_by_step_types && row.used_by_step_types.length > 0 ? (
                              row.used_by_step_types.join(", ")
                            ) : (
                              <span style={{ color: "var(--ochre)" }}>aucun runner</span>
                            )}
                          </td>
                          <td style={{ color: "var(--faint)" }}>{fmtRelative(row.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
