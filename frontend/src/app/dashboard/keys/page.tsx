"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { EmptyState } from "@/components/shell/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QueryError } from "@/components/ui/query-error";
import { apiKeysApi, type ApiKeyRow } from "@/lib/api";
import { useIsAdmin } from "@/lib/use-current-user";

/** The instance default (`WORKLESS_RATE_API`); only a label here, the API enforces it. */
const INSTANCE_DEFAULT = 120;

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Keys for external callers. The plaintext exists exactly once, at creation:
 * the database only ever sees its hash, so the page must show it now and say so.
 */
export default function ApiKeysPage() {
  const queryClient = useQueryClient();
  const isAdmin = useIsAdmin();

  const [name, setName] = useState("");
  const [expires, setExpires] = useState("");
  const [rateLimit, setRateLimit] = useState("");
  const [plaintext, setPlaintext] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["api-keys"],
    queryFn: () => apiKeysApi.list(),
  });

  const keys: ApiKeyRow[] = data?.data ?? [];

  const create = useMutation({
    mutationFn: () =>
      apiKeysApi.create({
        name: name.trim(),
        expires_at: expires ? new Date(expires).toISOString() : null,
        rate_limit: rateLimit === "" ? null : Number(rateLimit),
      }),
    onSuccess: (res) => {
      setPlaintext(res.data.key);
      setName("");
      setExpires("");
      setRateLimit("");
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("Clé créée — copiez-la maintenant, elle ne sera plus affichée.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotate = useMutation({
    mutationFn: (id: number) => apiKeysApi.rotate(id),
    onSuccess: (res) => {
      // The new plaintext exists once: show it in the same box as a creation.
      setPlaintext(res.data.key);
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("Clé remplacée — l'ancienne ne fonctionne plus. Copiez la nouvelle.");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => apiKeysApi.revoke(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("Clé révoquée");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim() === "") {
      toast.error("Un nom est requis");
      return;
    }
    create.mutate();
  };

  const copy = async () => {
    if (!plaintext) return;
    try {
      await navigator.clipboard.writeText(plaintext);
      toast.success("Clé copiée");
    } catch {
      toast.error("Copie refusée par le navigateur");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <Masthead
        index="09 — système"
        title="Clés d'API"
        description="Les clés qui appellent l'API depuis l'extérieur, leur plafond de requêtes et leur expiration. Une clé révoquée ne revient pas."
        meta={
          <MetaItem
            label="clés"
            value={isLoading ? "…" : isError ? "—" : keys.length}
          />
        }
      />

      {isAdmin && (
        <Card className="border-rule bg-surface p-5">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
            <div className="min-w-[14rem] flex-1">
              <label htmlFor="key-name" className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint">
                Nom
              </label>
              <Input
                id="key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bridge du labo"
                className="bg-raised border-rule text-paper placeholder:text-faint"
              />
            </div>

            <div className="min-w-[10rem]">
              <label htmlFor="key-expires" className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint">
                Expire le
              </label>
              <Input
                id="key-expires"
                type="date"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
                className="bg-raised border-rule text-paper"
              />
            </div>

            <div className="min-w-[12rem]">
              <label htmlFor="key-limit" className="mb-1 block text-[11px] uppercase tracking-[0.09em] text-faint">
                Requêtes / minute
              </label>
              <Input
                id="key-limit"
                type="number"
                min={1}
                max={10000}
                value={rateLimit}
                onChange={(e) => setRateLimit(e.target.value)}
                placeholder={`défaut de l'instance (${INSTANCE_DEFAULT})`}
                className="bg-raised border-rule text-paper placeholder:text-faint"
              />
            </div>

            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Création…" : "Créer la clé"}
            </Button>
          </form>

          <p className="mt-3 text-xs text-faint">
            Le plafond vide suit le défaut de l&apos;instance ({INSTANCE_DEFAULT}/min). Une clé
            qui importe des workflows peut avoir plus de marge qu&apos;un bridge qui ne fait
            qu&apos;exécuter.
          </p>
        </Card>
      )}

      {plaintext && (
        <div role="status" className="border border-ochre/40 bg-ochre/10 px-5 py-4">
          <p className="text-sm font-medium text-paper">
            Copiez cette clé maintenant : elle ne sera plus jamais affichée.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="break-all font-mono text-xs text-paper">{plaintext}</code>
            <Button variant="outline" size="sm" onClick={copy}>
              <Copy className="h-3.5 w-3.5 mr-1" /> Copier
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPlaintext(null)}>
              Fermer
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="text-center py-12 text-faint">Chargement…</div>
      ) : isError ? (
        <QueryError what="Les clés d'API" onRetry={() => refetch()} />
      ) : keys.length === 0 ? (
        <EmptyState
          label="clés d'api"
          title="Aucune clé"
          body="Une clé sert à appeler l'API depuis l'extérieur : un bridge, un script d'import, un CI. Elle se crée ici, s'affiche une fois, puis ne se lit plus."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule">
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Nom</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Plafond</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Requêtes / min</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Utilisée le</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Expire le</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-faint">Créée le</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-faint">Actions</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((key) => (
                  <tr key={key.id} className="border-b border-rule last:border-0 hover:bg-raised/30">
                    <td className="px-4 py-3 text-paper">
                      <span className="inline-flex items-center gap-2">
                        <KeyRound className="h-3.5 w-3.5 text-faint" />
                        {key.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted">
                      {key.rate_limit === null ? `défaut (${INSTANCE_DEFAULT})` : key.rate_limit}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-paper">{key.quota}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {/* A key nobody uses is the one safe to revoke; a key used a
                          minute ago will break something. */}
                      {key.last_used_at ? fmtDate(key.last_used_at) : "jamais"}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{fmtDate(key.expires_at)}</td>
                    <td className="px-4 py-3 text-xs text-muted">{fmtDate(key.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {isAdmin && (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs"
                            disabled={rotate.isPending}
                            onClick={() => {
                              if (
                                confirm(
                                  `Faire tourner la clé « ${key.name} » ? Une nouvelle clé prend sa place (même plafond, même expiration) et l'ancienne cesse de fonctionner.`,
                                )
                              ) {
                                rotate.mutate(key.id);
                              }
                            }}
                          >
                            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Faire tourner
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-xs text-brick hover:text-brick"
                            disabled={revoke.isPending}
                            onClick={() => {
                              if (confirm(`Révoquer la clé « ${key.name} » ? Elle cesse de fonctionner immédiatement.`)) {
                                revoke.mutate(key.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" /> Révoquer
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
