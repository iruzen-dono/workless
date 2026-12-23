import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { authApi, ApiError } from "../lib/api";
import { getServerUrl, setServerUrl, setToken, setUser } from "../lib/session";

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
    <div style={{ minHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <form onSubmit={submit} className="card" style={{ width: 380, padding: 22 }}>
        <div className="eyebrow">Workless Desktop</div>
        <h1 style={{ fontSize: 22, marginTop: 4, marginBottom: 2, fontWeight: 600 }}>Connexion</h1>
        <p style={{ color: "var(--muted)", fontSize: 12, marginBottom: 16 }}>
          L&apos;application se branche sur ton instance Workless — locale ou distante.
        </p>

        <label className="eyebrow" htmlFor="server">
          Instance
        </label>
        <input
          id="server"
          className="input"
          style={{ marginTop: 4, marginBottom: 12 }}
          value={server}
          onChange={(e) => setServer(e.target.value)}
          placeholder="http://localhost:8000"
          autoComplete="url"
        />

        <label className="eyebrow" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          className="input"
          style={{ marginTop: 4, marginBottom: 12 }}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          autoComplete="username"
          required
        />

        <label className="eyebrow" htmlFor="password">
          Mot de passe
        </label>
        <input
          id="password"
          className="input"
          style={{ marginTop: 4, marginBottom: 14 }}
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
              marginBottom: 12,
              padding: "7px 9px",
              border: "1px solid var(--brick)",
              background: "var(--brick-soft)",
              color: "var(--brick)",
              fontSize: 12,
            }}
          >
            {error}
          </div>
        )}

        <button className="btn primary" type="submit" disabled={busy} style={{ width: "100%", height: 32 }}>
          {busy ? "Connexion…" : "Se connecter"}
        </button>
      </form>
    </div>
  );
}
