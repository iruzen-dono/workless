import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { LogOut, RefreshCw, Server } from "lucide-react";
import { authApi } from "../lib/api";
import { DEFAULT_SERVER, clearSession, getServerUrl, getUser, setServerUrl } from "../lib/session";
import { fmtRelative } from "../lib/format";
import { Empty, ErrorCard, PageHeader } from "../components/ui";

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
    <div style={{ maxWidth: 760 }}>
      <PageHeader eyebrow="04 — réglages" title="Instance">
        L&apos;adresse de ton Workless et la session ouverte sur cette machine.
      </PageHeader>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 6,
        }}
      >
        <h2 style={{ fontSize: 14, fontWeight: 600 }}>Instance</h2>
        <span className="eyebrow">URL de l&apos;API</span>
      </div>

      <form className="card" style={{ padding: 14, marginBottom: 18 }} onSubmit={saveServer}>
        <label className="eyebrow" htmlFor="instance-url">
          Adresse de l&apos;instance
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
          <input
            id="instance-url"
            className="input"
            style={{ flex: 1, width: "auto", minWidth: 200 }}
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

        <p style={{ color: "var(--faint)", fontSize: 11, marginTop: 6 }}>
          {differs
            ? "Changer d'instance efface la session locale et affiche l'écran de connexion."
            : "Laisse vide pour revenir à l'instance par défaut (" + DEFAULT_SERVER + ")."}
        </p>

        {server.trim() !== DEFAULT_SERVER && (
          <button
            type="button"
            className="linkish"
            style={{ fontSize: 11, marginTop: 4 }}
            onClick={resetUrl}
          >
            Revenir à {DEFAULT_SERVER}
          </button>
        )}

        {urlError && (
          <div
            role="alert"
            style={{
              marginTop: 8,
              padding: "7px 9px",
              border: "1px solid var(--brick)",
              background: "var(--brick-soft)",
              color: "var(--brick)",
              fontSize: 12,
            }}
          >
            {urlError}
          </div>
        )}

        {notice && (
          <div
            role={notice.tone === "brick" ? "alert" : "status"}
            style={{
              marginTop: 8,
              padding: "7px 9px",
              fontSize: 12,
              border: `1px solid ${notice.tone === "brick" ? "var(--brick)" : "var(--ok)"}`,
              background: notice.tone === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
              color: notice.tone === "brick" ? "var(--brick)" : "var(--ok)",
            }}
          >
            {notice.text}
          </div>
        )}

        {test.phase === "ok" && testMetrics && (
          <div
            style={{
              marginTop: 10,
              padding: "8px 10px",
              border: "1px solid var(--rule)",
              background: "var(--raised)",
              fontSize: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                color: testUp === 1 ? "var(--ok)" : testUp === 0 ? "var(--brick)" : "var(--muted)",
              }}
            >
              <Server size={13} />
              {testUp === 1
                ? "Instance en ligne."
                : testUp === 0
                  ? "Instance hors ligne (workless_up=0)."
                  : "L'instance répond, mais /api/metrics n'expose pas workless_up."}
            </div>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "4px 14px",
                marginTop: 6,
                color: "var(--muted)",
                fontFamily: "var(--mono)",
                fontSize: 11,
              }}
            >
              {heartbeatAt && <span>heartbeat {fmtRelative(heartbeatAt)}</span>}
              <span>
                queue {testMetrics["workless_queue_pending"] ?? 0} en attente /{" "}
                {testMetrics["workless_queue_failed"] ?? 0} en échec
              </span>
              <span>{Object.keys(testMetrics).length} métrique(s)</span>
            </div>
          </div>
        )}

        {test.phase === "error" && (
          <div
            role="alert"
            style={{
              marginTop: 10,
              padding: "7px 9px",
              border: "1px solid var(--brick)",
              background: "var(--brick-soft)",
              color: "var(--brick)",
              fontSize: 12,
            }}
          >
            {test.message}
          </div>
        )}
      </form>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 6,
        }}
      >
        <h2 style={{ fontSize: 14, fontWeight: 600 }}>Session</h2>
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
      </div>

      <div className="card">
        {me.isError && (
          <div style={{ padding: 10 }}>
            <ErrorCard message={`Session non vérifiée : ${errorText(me.error)}`} />
          </div>
        )}

        {!user && me.isLoading && <Empty>Chargement de la session…</Empty>}
        {!user && !me.isLoading && !me.isError && <Empty>Aucune session locale.</Empty>}

        {user && (
          <table className="table">
            <tbody>
              <tr>
                <th style={{ width: 130 }}>Utilisateur</th>
                <td>{user.name}</td>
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
            gap: 10,
            padding: "10px 12px",
            borderTop: "1px solid var(--rule)",
          }}
        >
          <span style={{ color: "var(--faint)", fontSize: 11 }}>
            Le jeton reste sur cette machine (stockage local) ; la déconnexion l&apos;efface.
          </span>
          <button className="btn danger sm" onClick={logout} disabled={loggingOut}>
            <LogOut size={12} /> {loggingOut ? "Déconnexion…" : "Se déconnecter"}
          </button>
        </div>
      </div>
    </div>
  );
}
