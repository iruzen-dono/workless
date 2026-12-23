import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Ellipsis,
  KeyRound,
  RotateCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { apiKeysApi, type ApiKeyRow } from "../lib/api";
import { getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader } from "../components/ui";
import { fmtDate, fmtRelative } from "../lib/format";

function fmtDay(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", { year: "numeric", month: "short", day: "numeric" });
}

function expiryState(iso: string | null): "none" | "expired" | "soon" | "ok" {
  if (!iso) return "none";
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "none";
  const days = Math.ceil((at - Date.now()) / 86_400_000);
  if (days <= 0) return "expired";
  if (days <= 7) return "soon";
  return "ok";
}

function expiryInk(iso: string | null): string {
  const state = expiryState(iso);
  if (state === "expired") return "var(--brick)";
  if (state === "soon") return "var(--ochre)";
  if (state === "ok") return "var(--ok)";
  return "var(--idle)";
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

/**
 * Keys for external callers. The plaintext exists exactly once — at creation
 * or rotation — so the page shows it immediately and says it will not return.
 */
export default function Keys() {
  const qc = useQueryClient();
  const role = getUser()?.role;
  // Every /keys route is admin-only on the server; only short-circuit the read
  // when the session positively says "member", never when the role is unknown.
  const knownMember = role != null && role !== "admin";

  const [name, setName] = useState("");
  const [expires, setExpires] = useState("");
  const [rateLimit, setRateLimit] = useState("");
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (menuId === null) return;

    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuId(null);
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuId]);

  const list = useQuery({
    queryKey: ["api-keys"],
    queryFn: () => apiKeysApi.list(),
    enabled: !knownMember,
  });

  const keys: ApiKeyRow[] = list.data?.data ?? [];

  const create = useMutation({
    mutationFn: (payload: { name: string; expires_at: string | null; rate_limit: number | null }) =>
      apiKeysApi.create(payload),
    onSuccess: (res) => {
      setPlaintext(res.data.key);
      setCopied(false);
      setName("");
      setExpires("");
      setRateLimit("");
      setFormError(null);
      void qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: (err) => setFormError(err.message),
  });

  const rotate = useMutation({
    mutationFn: (id: number) => apiKeysApi.rotate(id),
    onSuccess: (res) => {
      setPlaintext(res.data.key);
      setCopied(false);
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: (err) => setActionError(err.message),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => apiKeysApi.revoke(id),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ["api-keys"] });
    },
    onError: (err) => setActionError(err.message),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();

    if (trimmed === "") {
      setFormError("Un nom est requis.");
      return;
    }

    let limit: number | null = null;
    if (rateLimit.trim() !== "") {
      const parsed = Number(rateLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) {
        setFormError("Le plafond doit être un entier entre 1 et 10 000 requêtes par minute.");
        return;
      }
      limit = parsed;
    }

    let expiresAt: string | null = null;
    if (expires !== "") {
      const at = new Date(expires);
      if (Number.isNaN(at.getTime())) {
        setFormError("Date d'expiration invalide.");
        return;
      }
      if (at.getTime() <= Date.now()) {
        setFormError("La date d'expiration doit être dans le futur.");
        return;
      }
      expiresAt = at.toISOString();
    }

    setFormError(null);
    create.mutate({ name: trimmed, expires_at: expiresAt, rate_limit: limit });
  };

  const copy = async () => {
    if (!plaintext) return;
    try {
      await navigator.clipboard.writeText(plaintext);
      setCopied(true);
    } catch {
      setActionError("Copie refusée par le système — sélectionne la clé et copie-la à la main.");
    }
  };

  return (
    <div style={{ maxWidth: 1080 }}>
      <PageHeader
        eyebrow="04 — réglages"
        title="Clés API"
        actions={
          !knownMember && list.data ? (
            <span className="eyebrow">
              {keys.length} clé{keys.length === 1 ? "" : "s"}
            </span>
          ) : undefined
        }
      >
        Les clés qui appellent l&apos;API depuis l&apos;extérieur, leur plafond de requêtes et leur
        expiration. Une clé révoquée ne revient pas.
      </PageHeader>

      {knownMember ? (
        <div
          className="card"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "10px 14px",
            borderColor: "var(--ochre)",
            background: "var(--ochre-soft)",
            color: "var(--ochre)",
            fontSize: 12,
          }}
        >
          <ShieldCheck size={14} />
          <span>
            Les clés d&apos;API sont réservées aux administrateurs du workspace. Demande à un admin
            de créer, faire tourner ou révoquer une clé.
          </span>
        </div>
      ) : (
        <>
          {plaintext && (
            <div
              role="status"
              className="card anim-pop"
              style={{
                padding: "12px 14px",
                borderColor: "var(--ochre)",
                background: "var(--ochre-soft)",
                marginBottom: 16,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  color: "var(--ochre)",
                }}
              >
                <KeyRound size={14} />
                <span className="eyebrow" style={{ color: "var(--ochre)" }}>
                  secret — affiché une seule fois
                </span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 6 }}>
                Copie cette clé maintenant : elle ne sera plus jamais affichée.
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                  marginTop: 10,
                }}
              >
                <code
                  style={{
                    flex: "1 1 280px",
                    minWidth: 0,
                    padding: "8px 10px",
                    borderRadius: "var(--r-sm)",
                    border: "1px solid var(--rule)",
                    background: "var(--ground)",
                    fontFamily: "var(--mono)",
                    fontSize: 12,
                    wordBreak: "break-all",
                  }}
                >
                  {plaintext}
                </code>
                <button className="btn sm" type="button" onClick={() => void copy()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? "Copiée" : "Copier"}
                </button>
                <button
                  className="btn sm ghost"
                  type="button"
                  onClick={() => {
                    setPlaintext(null);
                    setCopied(false);
                  }}
                >
                  <X size={12} /> Fermer
                </button>
              </div>
            </div>
          )}

          {list.isError && (
            <div style={{ marginBottom: 14 }}>
              <ErrorCard message={`Clés illisibles : ${(list.error as Error).message}`} />
            </div>
          )}

          {list.isLoading && (
            <>
              <SectionTitle>Nouvelle clé</SectionTitle>
              <div className="card" style={{ padding: 16, marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <div className="skeleton" style={{ height: 34, flex: "1 1 220px" }} />
                  <div className="skeleton" style={{ height: 34, width: 160 }} />
                  <div className="skeleton" style={{ height: 34, width: 190 }} />
                  <div className="skeleton" style={{ height: 34, width: 120, borderRadius: "var(--r-sm)" }} />
                </div>
              </div>
              <SectionTitle>Clés existantes</SectionTitle>
              <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div className="skeleton" style={{ height: 12, width: 130 }} />
                    <div className="skeleton" style={{ height: 12, width: 90 }} />
                    <div className="skeleton" style={{ height: 12, width: 70 }} />
                    <div className="skeleton" style={{ height: 12, flex: 1 }} />
                  </div>
                ))}
              </div>
            </>
          )}

          {list.data && (
            <>
              <SectionTitle aside={<span className="eyebrow">un secret par clé</span>}>
                Nouvelle clé
              </SectionTitle>
              <form
                className="card"
                onSubmit={submit}
                style={{ padding: "14px 16px", marginBottom: 22 }}
              >
                <div
                  style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}
                >
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <label
                      className="eyebrow"
                      htmlFor="key-name"
                      style={{ display: "block", marginBottom: 4 }}
                    >
                      Nom
                    </label>
                    <input
                      id="key-name"
                      className="input"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Bridge du labo"
                      autoComplete="off"
                    />
                  </div>

                  <div style={{ flex: "0 1 160px" }}>
                    <label
                      className="eyebrow"
                      htmlFor="key-expires"
                      style={{ display: "block", marginBottom: 4 }}
                    >
                      Expire le
                    </label>
                    <input
                      id="key-expires"
                      className="input"
                      type="date"
                      value={expires}
                      onChange={(event) => setExpires(event.target.value)}
                    />
                  </div>

                  <div style={{ flex: "0 1 190px" }}>
                    <label
                      className="eyebrow"
                      htmlFor="key-limit"
                      style={{ display: "block", marginBottom: 4 }}
                    >
                      Requêtes / minute
                    </label>
                    <input
                      id="key-limit"
                      className="input"
                      type="number"
                      min={1}
                      max={10000}
                      value={rateLimit}
                      onChange={(event) => setRateLimit(event.target.value)}
                      placeholder="défaut de l'instance"
                    />
                  </div>

                  <button
                    className="btn primary"
                    type="submit"
                    disabled={create.isPending}
                  >
                    {create.isPending ? "Création…" : "Créer la clé"}
                  </button>
                </div>

                {formError && (
                  <div role="alert" style={{ marginTop: 10, color: "var(--brick)", fontSize: 12 }}>
                    {formError}
                  </div>
                )}

                <p style={{ color: "var(--faint)", fontSize: 11.5, marginTop: 10, lineHeight: 1.5 }}>
                  Le plafond vide suit le défaut de l&apos;instance. Une clé qui importe des
                  workflows peut avoir plus de marge qu&apos;un bridge qui ne fait qu&apos;exécuter.
                </p>
              </form>

              {actionError && (
                <div style={{ marginBottom: 14 }}>
                  <ErrorCard message={actionError} />
                </div>
              )}

              <SectionTitle
                aside={
                  <span className="eyebrow">
                    {keys.length} clé{keys.length === 1 ? "" : "s"}
                  </span>
                }
              >
                Clés existantes
              </SectionTitle>

              {keys.length === 0 ? (
                <div className="card">
                  <Empty>
                    Aucune clé pour l&apos;instant. Une clé sert à appeler l&apos;API depuis
                    l&apos;extérieur : un bridge, un script d&apos;import, une CI. Elle se crée
                    ici, s&apos;affiche une fois, puis ne se lit plus.
                  </Empty>
                </div>
              ) : (
                <div className="card" style={{ overflowX: "auto" }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Nom</th>
                        <th>Plafond</th>
                        <th>Quota appliqué</th>
                        <th>Utilisée le</th>
                        <th>Expire le</th>
                        <th>Créée le</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {keys.map((key) => {
                        const expiry = expiryState(key.expires_at);
                        const open = menuId === key.id;

                        return (
                          <tr key={key.id}>
                            <td
                              style={{
                                boxShadow: `inset 2px 0 0 ${expiryInk(key.expires_at)}`,
                                paddingLeft: 14,
                              }}
                            >
                              <strong style={{ fontWeight: 600 }}>{key.name}</strong>
                            </td>
                            <td
                              className="mono"
                              style={{ color: key.rate_limit === null ? "var(--faint)" : undefined }}
                            >
                              {key.rate_limit === null
                                ? "défaut de l'instance"
                                : `${key.rate_limit} / min`}
                            </td>
                            <td className="mono">{key.quota} / min</td>
                            <td
                              style={{ color: "var(--muted)" }}
                              title={key.last_used_at ? fmtDate(key.last_used_at) : undefined}
                            >
                              {/* A key nobody uses is the one safe to revoke; a key
                                  used a minute ago will break something. */}
                              {key.last_used_at ? fmtRelative(key.last_used_at) : "jamais"}
                            </td>
                            <td style={{ color: "var(--muted)" }}>
                              {expiry === "none" && "jamais"}
                              {expiry === "expired" && (
                                <span
                                  className="pill brick"
                                  title={key.expires_at ? fmtDate(key.expires_at) : undefined}
                                >
                                  expirée
                                </span>
                              )}
                              {expiry === "soon" && (
                                <span
                                  className="pill ochre"
                                  title={key.expires_at ? fmtDate(key.expires_at) : undefined}
                                >
                                  bientôt
                                </span>
                              )}
                              {expiry === "ok" && (
                                <span title={key.expires_at ? fmtDate(key.expires_at) : undefined}>
                                  {fmtDay(key.expires_at)}
                                </span>
                              )}
                            </td>
                            <td style={{ color: "var(--muted)" }}>{fmtDay(key.created_at)}</td>
                            <td style={{ textAlign: "right" }}>
                              <div
                                ref={open ? menuRef : undefined}
                                style={{
                                  position: "relative",
                                  display: "inline-flex",
                                  justifyContent: "flex-end",
                                }}
                              >
                                <button
                                  className="btn sm ghost"
                                  type="button"
                                  aria-label={`Actions pour la clé ${key.name}`}
                                  aria-haspopup="menu"
                                  aria-expanded={open}
                                  onClick={() => setMenuId(open ? null : key.id)}
                                >
                                  <Ellipsis size={14} />
                                </button>

                                {open && (
                                  <div
                                    role="menu"
                                    className="card-raised anim-pop"
                                    style={{
                                      position: "absolute",
                                      top: "calc(100% + 4px)",
                                      right: 0,
                                      zIndex: 20,
                                      minWidth: 176,
                                      padding: 4,
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: 2,
                                    }}
                                  >
                                    <button
                                      className="btn sm ghost"
                                      role="menuitem"
                                      type="button"
                                      style={{ justifyContent: "flex-start", width: "100%" }}
                                      disabled={rotate.isPending}
                                      title="Même nom, même plafond, même expiration ; l'ancienne clé cesse de fonctionner."
                                      onClick={() => {
                                        setMenuId(null);
                                        if (
                                          window.confirm(
                                            `Faire tourner la clé « ${key.name} » ? Une nouvelle clé prend sa place (même plafond, même expiration) et l'ancienne cesse de fonctionner.`
                                          )
                                        ) {
                                          setActionError(null);
                                          rotate.mutate(key.id);
                                        }
                                      }}
                                    >
                                      <RotateCw size={12} /> Faire tourner
                                    </button>
                                    <button
                                      className="btn sm ghost"
                                      role="menuitem"
                                      type="button"
                                      style={{
                                        justifyContent: "flex-start",
                                        width: "100%",
                                        color: "var(--brick)",
                                      }}
                                      disabled={revoke.isPending}
                                      onClick={() => {
                                        setMenuId(null);
                                        if (
                                          window.confirm(
                                            `Révoquer la clé « ${key.name} » ? Elle cesse de fonctionner immédiatement.`
                                          )
                                        ) {
                                          setActionError(null);
                                          revoke.mutate(key.id);
                                        }
                                      }}
                                    >
                                      <Trash2 size={12} /> Révoquer
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
