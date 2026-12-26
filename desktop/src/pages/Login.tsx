import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { authApi, ApiError } from "../lib/api";
import { getServerUrl, setServerUrl, setToken, setUser } from "../lib/session";
import { Mark } from "../components/Mark";
import { TitleBar } from "../components/TitleBar";
import pkg from "../../package.json";

const INK_BG = "#060607";
const INK_TEXT = "#fafafa";
const INK_MUTED = "rgba(250, 250, 250, 0.62)";
const INK_FAINT = "rgba(250, 250, 250, 0.4)";
const INK_ACCENT = "#fafafa";

export default function Login() {
  const navigate = useNavigate();
  const [server, setServer] = useState(getServerUrl());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setServerUrl(server);

    try {
      const res = await authApi.login(email, password);
      setToken(res.data.token);
      setUser(res.data.user);

      // The login answer carries the bare user; /auth/me has the role and the
      // workspace, which the shell shows.
      try {
        const me = await authApi.me();
        const u = me.data as unknown as {
          id: number;
          name: string;
          email: string;
          role?: string;
          workspace?: { id: number; name: string };
        };
        setUser({ id: u.id, name: u.name, email: u.email, role: u.role, workspace: u.workspace });
      } catch {
        // not fatal: the login token already works
      }

      window.dispatchEvent(new CustomEvent("workless:login"));
      navigate("/", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "Email ou mot de passe incorrect."
          : err instanceof Error
            ? err.message
            : "Connexion impossible."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--ground)" }}>
      <TitleBar />
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
      {/* La marque, en encre — la face nuit de cet écran. */}
      <aside
        style={{
          flex: "1 1 54%",
          background: INK_BG,
          color: INK_TEXT,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "42px 46px",
          minWidth: 380,
          borderRight: "1px solid var(--rule)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Mark size={20} color={INK_TEXT} />
          <span style={{ fontFamily: "var(--serif)", fontSize: 23, letterSpacing: "-0.01em" }}>Workless</span>
        </div>

        <div>
          <div className="eyebrow" style={{ color: INK_FAINT }}>
            Workless Desktop
          </div>
          <h1
            className="display"
            style={{
              fontSize: "clamp(42px, 5.2vw, 70px)",
              color: INK_TEXT,
              marginTop: 14,
              lineHeight: 1,
            }}
          >
            Le travail se fait.
            <br />
            <em style={{ color: INK_ACCENT }}>Sans toi.</em>
          </h1>
          <p style={{ maxWidth: 430, marginTop: 22, color: INK_MUTED, fontSize: 14, lineHeight: 1.65 }}>
            Workless exécute tes workflows, garde la trace de chaque run et te prévient quand
            quelque chose casse. L&apos;app est le pupitre ; le web reste le navigateur.
          </p>
        </div>

        <div className="eyebrow" style={{ color: INK_FAINT }}>
          v{pkg.version} · pupitre
        </div>
      </aside>

      {/* Le formulaire, sur le papier. */}
      <main
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "40px 30px",
        }}
      >
        <form onSubmit={submit} style={{ width: 330 }}>
          <div className="eyebrow">Connexion</div>
          <h2 style={{ fontFamily: "var(--serif)", fontSize: 31, fontWeight: 500, letterSpacing: "-0.015em", marginTop: 4 }}>
            Ton instance
          </h2>
          <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 4, marginBottom: 22 }}>
            Locale ou distante — l&apos;app se branche dessus.
          </p>

          <label className="eyebrow" htmlFor="server">
            Instance
          </label>
          <input
            id="server"
            className="input"
            style={{ marginTop: 5, marginBottom: 14 }}
            value={server}
            onChange={(e) => setServer(e.target.value)}
            placeholder="http://localhost:8000"
            autoComplete="url"
            spellCheck={false}
          />

          <label className="eyebrow" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="input"
            style={{ marginTop: 5, marginBottom: 14 }}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            autoComplete="username"
            autoFocus
            required
          />

          <label className="eyebrow" htmlFor="password">
            Mot de passe
          </label>
          <input
            id="password"
            className="input"
            style={{ marginTop: 5, marginBottom: 16 }}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            autoComplete="current-password"
            required
          />

          {error && (
            <div
              role="alert"
              style={{
                marginBottom: 14,
                padding: "9px 11px",
                borderRadius: "var(--r-sm)",
                border: "1px solid rgba(161, 56, 46, 0.4)",
                background: "var(--brick-soft)",
                color: "var(--brick)",
                fontSize: 12.5,
                animation: "fadeUp 220ms var(--ease) both",
              }}
            >
              {error}
            </div>
          )}

          <button className="btn primary" type="submit" disabled={busy} style={{ width: "100%", height: 40, fontSize: 13.5 }}>
            {busy ? "Connexion…" : "Se connecter"}
          </button>

          <p style={{ marginTop: 16, fontSize: 11.5, color: "var(--faint)", lineHeight: 1.6 }}>
            Pas encore d&apos;instance ? Démarre la stack (<span className="mono">make up</span>) et
            pointe sur <span className="mono">http://localhost:8000</span>.
          </p>
        </form>
      </main>
      </div>
    </div>
  );
}
