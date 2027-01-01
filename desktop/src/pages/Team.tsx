import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, UserPlus, X } from "lucide-react";
import { invitationsApi, membersApi, type InvitationRow, type MemberRow } from "../lib/api";
import { getUser } from "../lib/session";
import { Empty, ErrorCard, PageHeader } from "../components/ui";

function fmtDay(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("fr-FR", { year: "numeric", month: "short", day: "numeric" });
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
 * Équipe : les membres de l'espace, leur rôle, et les invitations par lien.
 * Même contrat que la page web — le serveur garde le dernier admin et le
 * jeton d'invitation n'existe qu'une fois, à la création.
 */
export default function Team() {
  const qc = useQueryClient();
  const role = getUser()?.role;
  // Les routes /members en écriture et /invitations sont admin-only ; on ne
  // coupe la lecture que si la session dit positivement « member ».
  const knownMember = role != null && role !== "admin";
  const isAdmin = !knownMember;

  const [email, setEmail] = useState("");
  const [pick, setPick] = useState<"member" | "admin">("member");
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<"member" | "admin">("member");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const members = useQuery({ queryKey: ["members"], queryFn: () => membersApi.list() });
  const invitations = useQuery({
    queryKey: ["invitations"],
    queryFn: () => invitationsApi.list(),
    enabled: isAdmin,
  });

  const add = useMutation({
    mutationFn: () => membersApi.add({ email: email.trim(), role: pick }),
    onSuccess: () => {
      setEmail("");
      setErr(null);
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const setRole = useMutation({
    mutationFn: ({ id, next }: { id: number; next: "admin" | "member" }) =>
      membersApi.setRole(id, next),
    onSuccess: () => {
      setErr(null);
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => membersApi.remove(id),
    onSuccess: () => {
      setErr(null);
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const invite = useMutation({
    mutationFn: () => invitationsApi.create({ email: invEmail.trim(), role: invRole }),
    onSuccess: (res) => {
      setLink(res.data.url);
      setCopied(false);
      setInvEmail("");
      setInvRole("member");
      setErr(null);
      void qc.invalidateQueries({ queryKey: ["invitations"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const revokeInvite = useMutation({
    mutationFn: (id: number) => invitationsApi.revoke(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["invitations"] }),
    onError: (e: Error) => setErr(e.message),
  });

  const memberList: MemberRow[] = members.data?.data ?? [];
  const inviteList: InvitationRow[] = invitations.data?.data ?? [];

  const submitMember = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim() === "") {
      setErr("Une adresse est requise.");
      return;
    }
    add.mutate();
  };

  const submitInvite = (e: FormEvent) => {
    e.preventDefault();
    if (invEmail.trim() === "") {
      setErr("Une adresse est requise.");
      return;
    }
    invite.mutate();
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setErr("Copie refusée par le navigateur.");
    }
  };

  return (
    <div style={{ padding: "22px 26px", maxWidth: 960 }}>
      <PageHeader eyebrow="Réglages · Équipe" title="Équipe">
        <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 620 }}>
          Les membres de cet espace et leur rôle. Un admin invite une personne déjà
          inscrite par son adresse, ou crée un lien pour une adresse sans compte.
        </p>
      </PageHeader>

      {err && (
        <div style={{ marginBottom: 14 }}>
          <ErrorCard message={err} />
        </div>
      )}

      {/* Membres */}
      <SectionTitle
        aside={<span className="eyebrow">{members.isLoading ? "…" : `${memberList.length} membre(s)`}</span>}
      >
        Membres
      </SectionTitle>
      <div className="card" style={{ padding: 0, overflow: "hidden", marginBottom: 26 }}>
        {members.isError ? (
          <Empty>Les membres n&apos;ont pas pu être lus : {(members.error as Error).message}</Empty>
        ) : members.isLoading ? (
          <Empty>Lecture…</Empty>
        ) : memberList.length === 0 ? (
          <Empty>Personne n&apos;est encore là.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th style={{ paddingLeft: 14 }}>Membre</th>
                <th>Rôle</th>
                <th>Depuis</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {memberList.map((member) => (
                <tr key={member.id}>
                  <td style={{ paddingLeft: 14 }}>
                    <div style={{ fontWeight: 600 }}>{member.name ?? "—"}</div>
                    <div style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--faint)" }}>
                      {member.email}
                    </div>
                  </td>
                  <td>
                    {isAdmin ? (
                      <select
                        className="input"
                        aria-label={`Rôle de ${member.name ?? member.email}`}
                        value={member.role}
                        onChange={(e) =>
                          setRole.mutate({ id: member.id, next: e.target.value as "admin" | "member" })
                        }
                        style={{ width: 110 }}
                      >
                        <option value="member">Membre</option>
                        <option value="admin">Admin</option>
                      </select>
                    ) : (
                      <span className="pill idle">{member.role === "admin" ? "admin" : "membre"}</span>
                    )}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--faint)" }}>
                    {fmtDay(member.joined_at)}
                  </td>
                  <td style={{ textAlign: "right", paddingRight: 14 }}>
                    {isAdmin && (
                      <button
                        className="btn sm ghost"
                        type="button"
                        aria-label={`Retirer ${member.name ?? member.email}`}
                        title="Retirer de l'espace"
                        onClick={() => remove.mutate(member.id)}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isAdmin && (
        <>
          {/* Ajouter un membre existant */}
          <SectionTitle>Ajouter un membre</SectionTitle>
          <form className="card" onSubmit={submitMember} style={{ padding: "14px 16px", marginBottom: 22 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <label style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="eyebrow">adresse e-mail</span>
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="camille@example.com"
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="eyebrow">rôle</span>
                <select
                  className="input"
                  value={pick}
                  onChange={(e) => setPick(e.target.value as "member" | "admin")}
                >
                  <option value="member">Membre</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <button className="btn primary" type="submit" disabled={add.isPending}>
                <UserPlus size={13} />
                Ajouter
              </button>
            </div>
          </form>

          {/* Invitation par lien */}
          <SectionTitle aside={<span className="eyebrow">compte inexistant</span>}>
            Invitation par lien
          </SectionTitle>
          <form className="card" onSubmit={submitInvite} style={{ padding: "14px 16px", marginBottom: 22 }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <label style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="eyebrow">adresse à inviter</span>
                <input
                  className="input"
                  type="email"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  placeholder="camille@example.com"
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="eyebrow">rôle</span>
                <select
                  className="input"
                  value={invRole}
                  onChange={(e) => setInvRole(e.target.value as "member" | "admin")}
                >
                  <option value="member">Membre</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <button className="btn" type="submit" disabled={invite.isPending}>
                <Link2 size={13} />
                Créer le lien
              </button>
            </div>

            {link && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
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
                  {link}
                </code>
                <button className="btn sm" type="button" onClick={() => void copy()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? "Copié" : "Copier"}
                </button>
                <button
                  className="btn sm ghost"
                  type="button"
                  onClick={() => {
                    setLink(null);
                    setCopied(false);
                  }}
                >
                  <X size={12} /> Fermer
                </button>
              </div>
            )}
          </form>

          {inviteList.length > 0 && (
            <>
              <SectionTitle>Invitations en attente</SectionTitle>
              <div className="card" style={{ padding: 0, overflow: "hidden" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ paddingLeft: 14 }}>Adresse</th>
                      <th>Rôle</th>
                      <th>Expire</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inviteList.map((invitation) => (
                      <tr key={invitation.id}>
                        <td style={{ paddingLeft: 14, fontFamily: "var(--mono)", fontSize: 12 }}>
                          {invitation.email}
                        </td>
                        <td>{invitation.role === "admin" ? "admin" : "membre"}</td>
                        <td style={{ fontFamily: "var(--mono)", fontSize: 11, color: invitation.expired ? "var(--muted)" : "var(--faint)" }}>
                          {invitation.expired ? "expirée" : fmtDay(invitation.expires_at)}
                        </td>
                        <td style={{ textAlign: "right", paddingRight: 14 }}>
                          <button
                            className="btn sm ghost"
                            type="button"
                            aria-label={`Révoquer l'invitation de ${invitation.email}`}
                            title="Révoquer l'invitation"
                            onClick={() => revokeInvite.mutate(invitation.id)}
                          >
                            <X size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
