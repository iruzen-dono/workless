import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { LogOut, RefreshCw, Server } from "lucide-react";
import { authApi } from "../lib/api";
import { DEFAULT_SERVER, clearSession, getServerUrl, getUser, setServerUrl } from "../lib/session";
import { fmtRelative } from "../lib/format";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { UpdatePanel } from "../components/UpdatePanel";

type TestResult =
  | { phase: "idle" }
  | { phase: "testing" }
  | { phase: "ok"; metrics: Record<string, number> }
  | { phase: "error"; message: string };

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Erreur inconnue.";
}

function normalizeServer(value: string): { url: string; error: string | null } {
  const raw = value.trim();
  if (raw === "") return { url: DEFAULT_SERVER, error: null };

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: "", error: "URL invalide : commence par http:// ou https://." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { url: "", error: "Seuls http:// et https:// sont acceptés." };
  }

  return { url: raw.replace(/\/+$/, ""), error: null };
}

/** Asks a candidate instance for its Prometheus gauges; 6 s at most. */
async function probeInstance(baseUrl: string): Promise<Record<string, number>> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${baseUrl}/api/metrics`, {
      signal: controller.signal,
      headers: { Accept: "text/plain" },
    });

    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? "l'API a répondu 404 — métriques désactivées (WORKLESS_METRICS_ENABLED=false) ?"
          : `l'API a répondu ${res.status}`
      );
    }

    const text = await res.text();
    const out: Record<string, number> = {};

    for (const line of text.split("\n")) {
      if (!line || line.startsWith("#")) continue;
      const match = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([-+0-9.eE]+)$/);
      if (match) out[match[1]] = Number(match[2]);
    }

    return out;
  } finally {
    window.clearTimeout(timer);
  }
}

function probeErrorMessage(err: unknown): string {
  if (err instanceof DOMException && err.name === "AbortError") {
    return "délai dépassé : l'instance n'a pas répondu en 6 s.";
  }
  if (err instanceof TypeError) {
    return "instance injoignable (réseau, CORS, ou adresse incorrecte).";
  }
  return errorText(err);
}

function roleLabel(role: string | null | undefined): string {
  if (role === "admin") return "admin";
  if (role === "member") return "membre";
  return "—";
}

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

function MetricCell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div style={{ background: "var(--surface)", padding: "9px 11px", minWidth: 0 }}>
      <div className="eyebrow">{label}</div>
      <div
        className="mono"
        style={{ fontSize: 14, marginTop: 2, lineHeight: 1.3, overflowWrap: "anywhere" }}
      >
        {value}
      </div>
      {hint && <div style={{ fontSize: 10.5, color: "var(--faint)", marginTop: 1 }}>{hint}</div>}
    </div>
  );
}

export default function Settings() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const stored = getServerUrl();
  const [server, setServerInput] = useState(stored);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "brick"; text: string } | null>(null);
  const [test, setTest] = useState<TestResult>({ phase: "idle" });
  const [loggingOut, setLoggingOut] = useState(false);

  // The live answer has the role and workspace; the cached snapshot covers a
  // slow or unreachable /auth/me.
  const me = useQuery({ queryKey: ["me"], queryFn: () => authApi.me(), retry: false });
  const user = me.data?.data ?? getUser();

  const probe = useMutation({
    mutationFn: (url: string) => probeInstance(url),
    onSuccess: (metrics) => setTest({ phase: "ok", metrics }),
    onError: (err) => setTest({ phase: "error", message: `Test impossible : ${probeErrorMessage(err)}` }),
  });

  const normalized = normalizeServer(server);
  const differs = normalized.url !== "" && normalized.url !== stored;

  let host = stored;
  try {
    host = new URL(stored).host;
  } catch {
    // keep the raw URL
  }

  const saveServer = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (normalized.error) {
      setUrlError(normalized.error);
      return;
    }
    setUrlError(null);

    if (normalized.url === stored) {
      setServerInput(normalized.url);
      setServerUrl(normalized.url);
      setNotice({ tone: "ok", text: "URL de l'instance enregistrée." });
      return;
    }

    // The bearer token belongs to the previous instance: a new one needs its
    // own login, so the session goes with the URL change.
    setServerUrl(normalized.url);
    clearSession();
    qc.clear();
    navigate("/login", { replace: true });
  };

  const runProbe = () => {
    setNotice(null);
    if (normalized.error) {
      setUrlError(normalized.error);
      return;
    }
    setUrlError(null);
    setTest({ phase: "testing" });
    probe.mutate(normalized.url);
  };

  const resetUrl = () => {
    setServerInput(DEFAULT_SERVER);
    setUrlError(null);
    setTest({ phase: "idle" });
    setNotice(null);
  };

  const logout = async () => {
    setLoggingOut(true);
    setNotice(null);
    try {
      await authApi.logout();
    } catch {
      // the token may already be dead — the local session goes anyway
    }
    clearSession();
    qc.clear();
    navigate("/login", { replace: true });
  };

  const testMetrics = test.phase === "ok" ? test.metrics : null;
  const testUp = testMetrics ? testMetrics["workless_up"] : undefined;
  const heartbeat = testMetrics ? testMetrics["workless_heartbeat_timestamp"] : undefined;
  const heartbeatAt = heartbeat !== undefined ? new Date(heartbeat * 1000).toISOString() : null;

  return (
    <div style={{ maxWidth: 800 }}>
      <PageHeader eyebrow="04 — réglages" title="Instance">
        L&apos;adresse de ton Workless et la session ouverte sur cette machine.
      </PageHeader>

      <SectionTitle aside={<span className="eyebrow">URL de l&apos;API</span>}>Instance</SectionTitle>

      <form className="card" style={{ padding: "14px 16px", marginBottom: 24 }} onSubmit={saveServer}>
        <label className="eyebrow" htmlFor="instance-url">
          Adresse de l&apos;instance
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
          <input
            id="instance-url"
            className="input"
            style={{ flex: "1 1 260px", width: "auto", minWidth: 0 }}
            value={server}
            onChange={(e) => {
              setServerInput(e.target.value);
              setUrlError(null);
              setNotice(null);
              setTest({ phase: "idle" });
            }}
            placeholder={DEFAULT_SERVER}
            autoComplete="url"
            spellCheck={false}
          />
          <button type="button" className="btn" onClick={runProbe} disabled={probe.isPending}>
            <RefreshCw size={12} /> {probe.isPending ? "Test…" : "Tester"}
          </button>
          <button type="submit" className={differs ? "btn danger" : "btn primary"}>
            {differs ? "Changer d'instance" : "Enregistrer"}
          </button>
        </div>

        <p style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 8, lineHeight: 1.5 }}>
          {differs
            ? "Changer d'instance efface la session locale et affiche l'écran de connexion."
            : "Laisse vide pour revenir à l'instance par défaut (" + DEFAULT_SERVER + ")."}
        </p>

        {server.trim() !== DEFAULT_SERVER && (
          <button
            type="button"
            className="linkish"
            style={{ fontSize: 11.5, marginTop: 4 }}
            onClick={resetUrl}
          >
            Revenir à {DEFAULT_SERVER}
          </button>
        )}

        {urlError && (
          <div style={{ marginTop: 10 }}>
            <ErrorCard message={urlError} />
          </div>
        )}

        {notice && (
          <div
            role={notice.tone === "brick" ? "alert" : "status"}
            style={{
              marginTop: 10,
              padding: "8px 10px",
              fontSize: 12,
              borderRadius: "var(--r-sm)",
              border: `1px solid ${notice.tone === "brick" ? "var(--brick)" : "var(--ok)"}`,
              background: notice.tone === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
              color: notice.tone === "brick" ? "var(--brick)" : "var(--ok)",
            }}
          >
            {notice.text}
          </div>
        )}

        {test.phase === "testing" && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
              color: "var(--faint)",
              fontSize: 12,
            }}
          >
            <div className="spinner" /> Interrogation de /api/metrics…
          </div>
        )}

        {test.phase === "ok" && testMetrics && (
          <div
            style={{
              marginTop: 12,
              padding: "12px 14px",
              borderRadius: "var(--r-md)",
              border: "1px solid var(--rule)",
              background: "var(--raised)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                color: testUp === 1 ? "var(--ok)" : testUp === 0 ? "var(--brick)" : "var(--muted)",
              }}
            >
              <Server size={14} />
              <span>
                {testUp === 1
                  ? "Instance en ligne."
                  : testUp === 0
                    ? "Instance hors ligne (workless_up=0)."
                    : "L'instance répond, mais /api/metrics n'expose pas workless_up."}
              </span>
              <span
                className={`pill ${testUp === 1 ? "ok" : testUp === 0 ? "brick" : "idle"}`}
                style={{ marginLeft: "auto" }}
              >
                {testUp === 1 ? "en ligne" : testUp === 0 ? "hors ligne" : "inconnu"}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 1,
                marginTop: 12,
                borderRadius: "var(--r-sm)",
                background: "var(--rule)",
                overflow: "hidden",
              }}
            >
              <MetricCell
                label="Heartbeat"
                value={heartbeatAt ? fmtRelative(heartbeatAt) : "—"}
                hint="dernier tick du scheduler"
              />
              <MetricCell
                label="Queue"
                value={`${testMetrics["workless_queue_pending"] ?? 0} / ${testMetrics["workless_queue_failed"] ?? 0}`}
                hint="attente / échec"
              />
              <MetricCell
                label="Métriques"
                value={String(Object.keys(testMetrics).length)}
                hint="exposées par l'instance"
              />
            </div>
          </div>
        )}

        {test.phase === "error" && (
          <div style={{ marginTop: 10 }}>
            <ErrorCard message={test.message} />
          </div>
        )}
      </form>

      <SectionTitle
        aside={
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="eyebrow">{host}</span>
            <button
              className="btn ghost sm"
              onClick={() => void me.refetch()}
              disabled={me.isFetching}
              title="Relire /auth/me"
            >
              <RefreshCw size={11} /> {me.isFetching ? "Vérification…" : "Vérifier"}
            </button>
          </div>
        }
      >
        Session
      </SectionTitle>

      <div className="card">
        {me.isError && (
          <div style={{ padding: 12 }}>
            <ErrorCard message={`Session non vérifiée : ${errorText(me.error)}`} />
          </div>
        )}

        {!user && me.isLoading && (
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            {[0, 1, 2, 3].map((index) => (
              <div key={index} style={{ display: "flex", gap: 12 }}>
                <div className="skeleton" style={{ height: 12, width: 90 }} />
                <div className="skeleton" style={{ height: 12, width: index === 0 ? 180 : 240 }} />
              </div>
            ))}
          </div>
        )}
        {!user && !me.isLoading && !me.isError && <Empty>Aucune session locale.</Empty>}

        {user && (
          <table className="table">
            <tbody>
              <tr>
                <th style={{ width: 140 }}>Utilisateur</th>
                <td style={{ fontWeight: 600 }}>{user.name}</td>
              </tr>
              <tr>
                <th>Email</th>
                <td className="mono">{user.email}</td>
              </tr>
              <tr>
                <th>Rôle</th>
                <td>
                  {user.role ? (
                    <span className={`pill ${user.role === "admin" ? "signal" : "idle"}`}>
                      {roleLabel(user.role)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
              <tr>
                <th>Workspace</th>
                <td>{user.workspace?.name ?? "—"}</td>
              </tr>
              <tr>
                <th>Instance</th>
                <td className="mono">{stored}</td>
              </tr>
            </tbody>
          </table>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "10px 12px",
            borderTop: "1px solid var(--rule)",
          }}
        >
          <span style={{ color: "var(--faint)", fontSize: 11.5, lineHeight: 1.5 }}>
            Le jeton reste sur cette machine (stockage local) ; la déconnexion l&apos;efface.
          </span>
          <button className="btn danger sm" onClick={logout} disabled={loggingOut}>
            <LogOut size={12} /> {loggingOut ? "Déconnexion…" : "Se déconnecter"}
          </button>
        </div>
      </div>

      <SectionTitle aside={<span className="eyebrow">auto-update</span>}>Mises à jour</SectionTitle>
      <UpdatePanel />
    </div>
  );
}
