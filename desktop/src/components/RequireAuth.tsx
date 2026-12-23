import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { isAuthenticated } from "../lib/session";

/**
 * Gate of the shell: a session means a token in the store. The API client fires
 * `workless:unauthorized` on a 401 — the gate drops to the login screen without
 * reloading the window.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const [authed, setAuthed] = useState(isAuthenticated());

  useEffect(() => {
    const onUnauthorized = () => setAuthed(false);
    const onLogin = () => setAuthed(true);

    window.addEventListener("workless:unauthorized", onUnauthorized);
    window.addEventListener("workless:login", onLogin);
    return () => {
      window.removeEventListener("workless:unauthorized", onUnauthorized);
      window.removeEventListener("workless:login", onLogin);
    };
  }, []);

  if (!authed) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
