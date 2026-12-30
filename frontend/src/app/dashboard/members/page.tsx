"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shell/empty-state";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QueryError } from "@/components/ui/query-error";
import { membersApi, workspacesApi, type MemberRow } from "@/lib/api";
import { useCurrentUser, useIsAdmin } from "@/lib/use-current-user";

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Who belongs to this workspace, and with which role. Admins invite an
 * account that already exists by e-mail; the workspace always keeps at least
 * one admin, so the last one cannot be demoted or removed.
 */
export default function MembersPage() {
  const queryClient = useQueryClient();
  const isAdmin = useIsAdmin();
  const { data: me } = useCurrentUser();
  const myId = me?.data.id;
  const workspace = me?.data.workspace;

  // A draft: null follows the workspace from the API, a string is what the
  // admin is typing. The displayed value is derived — no effect needed.
  const [draftName, setDraftName] = useState<string | null>(null);
  const wsName = draftName ?? workspace?.name ?? "";

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["members"],
    queryFn: () => membersApi.list(),
  });

  const members: MemberRow[] = data?.data ?? [];

  const rename = useMutation({
    mutationFn: () => workspacesApi.rename(workspace!.id, wsName.trim()),
    onSuccess: () => {
      setDraftName(null);
      queryClient.invalidateQueries({ queryKey: ["current-user"] });
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      toast.success("Espace renommé");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const add = useMutation({
    mutationFn: () => membersApi.add({ email: email.trim(), role }),
    onSuccess: (res) => {
      setEmail("");
      setRole("member");
      queryClient.invalidateQueries({ queryKey: ["members"] });
      toast.success(`${res.data.name ?? res.data.email} est membre`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const setRoleOf = useMutation({
    mutationFn: ({ id, next }: { id: number; next: "admin" | "member" }) =>
      membersApi.setRole(id, next),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members"] });
      toast.success("Rôle changé");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => membersApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members"] });
      toast.success("Membre retiré");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (email.trim() === "") {
      toast.error("Une adresse est requise");
      return;
    }
    add.mutate();
  };

  return (
    <div className="p-6 space-y-6">
      <Masthead
        index="11 — système"
        title="Équipe"
        description="Les membres de cet espace et leur rôle. Un admin invite une personne déjà inscrite par son adresse ; l'espace garde toujours au moins un admin."
        meta={
          <MetaItem
            label="membres"
            value={isLoading ? "…" : isError ? "—" : members.length}
          />
        }
      />

      {isAdmin && workspace && (
        <Card className="border-rule bg-surface p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (wsName.trim() === "") {
                toast.error("Un nom est requis");
                return;
              }
              if (wsName.trim() === workspace.name) return;
              rename.mutate();
            }}
            className="flex flex-wrap items-end gap-4"
          >
            <div className="min-w-[14rem] flex-1">
              <label
                htmlFor="workspace-name"
                className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint"
              >
                Nom de l&apos;espace
              </label>
              <Input
                id="workspace-name"
                value={wsName}
                onChange={(e) => setDraftName(e.target.value)}
                className="bg-raised border-rule text-paper"
              />
            </div>
            <Button type="submit" disabled={rename.isPending}>
              Renommer
            </Button>
          </form>
        </Card>
      )}

      {isAdmin && (
        <Card className="border-rule bg-surface p-5">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
            <div className="min-w-[14rem] flex-1">
              <label
                htmlFor="member-email"
                className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint"
              >
                Adresse e-mail
              </label>
              <Input
                id="member-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="camille@example.com"
                className="bg-raised border-rule text-paper placeholder:text-faint"
              />
            </div>

            <div className="min-w-[8rem]">
              <label
                htmlFor="member-role"
                className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint"
              >
                Rôle
              </label>
              <select
                id="member-role"
                value={role}
                onChange={(e) => setRole(e.target.value as "admin" | "member")}
                className="h-9 w-full rounded-md border border-rule bg-raised px-3 text-[13px] text-paper"
              >
                <option value="member">Membre</option>
                <option value="admin">Admin</option>
              </select>
            </div>

            <Button type="submit" disabled={add.isPending}>
              <UserPlus className="h-4 w-4" />
              Ajouter
            </Button>
          </form>
        </Card>
      )}

      {isError ? (
        <QueryError what="Les membres" onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="text-[13px] text-muted">Chargement…</p>
      ) : members.length === 0 ? (
        <EmptyState
          label="équipe"
          title="Personne n'est encore là"
          body="Invitez une adresse déjà inscrite : la personne arrive dans cet espace avec le rôle choisi."
        />
      ) : (
        <div className="overflow-x-auto border border-rule bg-surface">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-rule text-[10px] uppercase tracking-[0.09em] text-faint">
                <th className="px-4 py-2.5 font-normal">Membre</th>
                <th className="px-4 py-2.5 font-normal">Rôle</th>
                <th className="px-4 py-2.5 font-normal">Depuis</th>
                <th className="px-4 py-2.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-b border-rule last:border-b-0">
                  <td className="px-4 py-2.5">
                    <p className="text-paper">
                      {member.name ?? "—"}
                      {member.user_id === myId && (
                        <span className="ml-2 font-mono text-[10px] text-faint">vous</span>
                      )}
                    </p>
                    <p className="font-mono text-[11px] text-faint">{member.email}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    {isAdmin ? (
                      <select
                        aria-label={`Rôle de ${member.name ?? member.email}`}
                        value={member.role}
                        onChange={(e) =>
                          setRoleOf.mutate({
                            id: member.id,
                            next: e.target.value as "admin" | "member",
                          })
                        }
                        className="rounded-md border border-rule bg-raised px-2 py-1 text-[12px] text-paper"
                      >
                        <option value="member">Membre</option>
                        <option value="admin">Admin</option>
                      </select>
                    ) : (
                      <span className="font-mono text-[11px] text-muted">
                        {member.role === "admin" ? "admin" : "membre"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-faint">
                    {fmtDate(member.joined_at)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => remove.mutate(member.id)}
                        aria-label={`Retirer ${member.name ?? member.email}`}
                        title="Retirer du workspace"
                        className="text-faint transition-colors hover:text-brick"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
