import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ChevronDown,
  Inbox,
  Mail,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Plug,
} from "lucide-react";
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
  icon: typeof Plug;
  fields: FieldDef[];
}

// Keys mirror the server's connect-time schemas: an unknown key is a 422, and a
// missing required one is too, so the form asks exactly for what the API accepts.
const DEFS: IntegrationDef[] = [
  {
    type: "slack",
    label: "Slack",
    description: "Messages dans un canal via webhook entrant.",
    icon: MessageSquare,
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
    icon: MessageSquare,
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
    icon: Send,
    fields: [
      { key: "bot_token", label: "Token du bot", type: "password", required: true },
      { key: "chat_id", label: "Chat ID", required: true, placeholder: "@canal ou -123456" },
    ],
  },
  {
    type: "smtp",
    label: "Email (SMTP)",
    description: "Serveur d'envoi des étapes email et email_send.",
    icon: Mail,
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
    icon: Inbox,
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
    icon: Sparkles,
    fields: [{ key: "api_key", label: "Clé API", type: "password", required: true }],
  },
  {
    type: "anthropic",
    label: "Anthropic",
    description: "Clé API pour les étapes ai dont le fournisseur est anthropic.",
    icon: Bot,
    fields: [{ key: "api_key", label: "Clé API", type: "password", required: true }],
  },
];

function SectionTitle({ children, aside }: { children: string; aside?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
        marginBottom: 8,
      }}
    >
      <h2 style={{ fontSize: 15, fontWeight: 650, letterSpacing: "-0.01em" }}>{children}</h2>
      {aside}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <div className="skeleton" style={{ width: 30, height: 30, borderRadius: "var(--r-sm)" }} />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="skeleton" style={{ height: 12, width: "42%" }} />
          <div className="skeleton" style={{ height: 10, width: "68%" }} />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 12 }}>
        <div className="skeleton" style={{ height: 10, width: "92%" }} />
        <div className="skeleton" style={{ height: 10, width: "76%" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14 }}>
        <div className="skeleton" style={{ height: 10, width: "35%" }} />
        <div className="skeleton" style={{ height: 26, width: 92, borderRadius: "var(--r-xs)" }} />
      </div>
    </div>
  );
}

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
  const connectedCount = rows.length;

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
          className="card"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 16,
            padding: "10px 14px",
            borderColor: "var(--ochre)",
            background: "var(--ochre-soft)",
            color: "var(--ochre)",
            fontSize: 12,
          }}
        >
          <ShieldCheck size={14} />
          <span>
            Lecture seule : connecter ou reconfigurer un identifiant demande le rôle administrateur
            du workspace.
          </span>
        </div>
      )}

      {list.isError && (
        <div style={{ marginBottom: 14 }}>
          <ErrorCard message={`Intégrations illisibles : ${(list.error as Error).message}`} />
        </div>
      )}

      {list.isLoading && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
            gap: 12,
          }}
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <CardSkeleton key={index} />
          ))}
        </div>
      )}

      {list.data && (
        <>
          <SectionTitle
            aside={
              <span className="eyebrow">
                {connectedCount} connecté{connectedCount === 1 ? "" : "s"}
              </span>
            }
          >
            Services
          </SectionTitle>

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
              gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
              gap: 12,
              alignItems: "start",
            }}
          >
            {DEFS.map((def) => {
              const row = rows.find((candidate) => candidate.type === def.type);
              const open = openType === def.type;
              const usedBy = row?.used_by_step_types;
              const Icon = def.icon;

              return (
                <div
                  key={def.type}
                  className="card"
                  style={{
                    padding: "14px 14px 12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    gridColumn: open ? "1 / -1" : undefined,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <div
                      aria-hidden
                      style={{
                        width: 30,
                        height: 30,
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: "var(--r-sm)",
                        border: "1px solid var(--rule)",
                        background: row ? "var(--signal-soft)" : "var(--raised)",
                        color: row ? "var(--signal)" : "var(--muted)",
                      }}
                    >
                      <Icon size={15} strokeWidth={1.8} />
                    </div>

                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5, letterSpacing: "-0.005em" }}>{def.label}</strong>
                        <span
                          className="eyebrow"
                          style={{ textTransform: "none", letterSpacing: 0 }}
                        >
                          {def.type}
                        </span>
                      </div>
                      <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 3, lineHeight: 1.5 }}>
                        {def.description}
                      </p>
                    </div>

                    <span className={row ? "pill ok" : "pill idle"}>
                      {row ? "connecté" : "non connecté"}
                    </span>
                  </div>

                  {row && (
                    <div
                      style={{
                        fontSize: 11.5,
                        lineHeight: 1.5,
                        color: usedBy && usedBy.length === 0 ? "var(--ochre)" : "var(--faint)",
                      }}
                    >
                      <span className="mono" style={{ fontSize: 11 }}>
                        {usedBy === undefined
                          ? "connecté"
                          : usedBy.length > 0
                            ? `lu par ${usedBy.join(", ")}`
                            : "aucun runner ne lit ce type — vérifie le nom"}
                      </span>
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: "auto",
                      paddingTop: 10,
                      borderTop: "1px solid var(--rule)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <span className="eyebrow" style={{ letterSpacing: "0.08em" }}>
                      {row ? `connecté ${fmtRelative(row.created_at)}` : "aucun identifiant"}
                    </span>
                    <button
                      className={open ? "btn sm ghost" : "btn sm"}
                      type="button"
                      disabled={knownMember}
                      title={
                        knownMember ? "Réservé aux administrateurs du workspace" : undefined
                      }
                      aria-expanded={open}
                      onClick={() => toggle(def.type)}
                    >
                      {open ? "Fermer" : row ? "Reconfigurer" : "Connecter"}
                      <ChevronDown
                        size={12}
                        style={{
                          transform: open ? "rotate(180deg)" : undefined,
                          transition: "transform var(--fast) var(--ease)",
                        }}
                      />
                    </button>
                  </div>

                  {open && (
                    <form
                      onSubmit={(event) => submitDef(event, def)}
                      style={{
                        borderTop: "1px solid var(--rule)",
                        paddingTop: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            def.fields.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr",
                          gap: "10px 12px",
                        }}
                      >
                        {def.fields.map((field) => (
                          <div key={field.key} style={{ minWidth: 0 }}>
                            <label
                              className="eyebrow"
                              htmlFor={`int-${def.type}-${field.key}`}
                              style={{ display: "block", marginBottom: 4 }}
                            >
                              {field.label}
                              {field.required ? " *" : ""}
                            </label>
                            <input
                              id={`int-${def.type}-${field.key}`}
                              className="input"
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
                      </div>

                      {formError && (
                        <div
                          role="alert"
                          style={{ color: "var(--brick)", fontSize: 12, marginTop: 10 }}
                        >
                          {formError}
                        </div>
                      )}

                      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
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
              marginTop: 26,
              alignItems: "start",
            }}
          >
            <div>
              <SectionTitle>Jeton nommé</SectionTitle>
              <form className="card" onSubmit={submitCustom} style={{ padding: "14px 16px" }}>
                <p style={{ color: "var(--muted)", fontSize: 12, lineHeight: 1.6, marginBottom: 12 }}>
                  Un identifiant libre, appelé par nom depuis une étape (clé{" "}
                  <code style={{ color: "var(--paper)" }}>integration</code> de sa config). Le jeton
                  part en en-tête <code style={{ color: "var(--paper)" }}>Authorization: ***</code>
                </p>

                <label
                  className="eyebrow"
                  htmlFor="custom-type"
                  style={{ display: "block", marginBottom: 4 }}
                >
                  Nom du type
                </label>
                <input
                  id="custom-type"
                  className="input"
                  style={{ marginBottom: 10 }}
                  value={customType}
                  onChange={(event) => setCustomType(event.target.value)}
                  placeholder="github"
                  autoComplete="off"
                  disabled={knownMember}
                />

                <label
                  className="eyebrow"
                  htmlFor="custom-token"
                  style={{ display: "block", marginBottom: 4 }}
                >
                  Jeton
                </label>
                <input
                  id="custom-token"
                  className="input"
                  style={{ marginBottom: 10 }}
                  type="password"
                  value={customToken}
                  onChange={(event) => setCustomToken(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="off"
                  disabled={knownMember}
                />

                {customError && (
                  <div role="alert" style={{ color: "var(--brick)", fontSize: 12, marginBottom: 10 }}>
                    {customError}
                  </div>
                )}

                <button
                  className="btn sm"
                  type="submit"
                  disabled={connectCustom.isPending || knownMember}
                >
                  {connectCustom.isPending ? "Connexion…" : "Connecter"}
                </button>
              </form>
            </div>

            <div>
              <SectionTitle
                aside={
                  <span className="eyebrow">
                    {orphans.length} hors liste
                  </span>
                }
              >
                Autres identifiants
              </SectionTitle>
              <div className="card" style={{ overflowX: "auto" }}>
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
