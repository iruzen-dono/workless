"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Workflow,
  MoreHorizontal,
  Upload,
  Download,
  Copy,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { QueryError } from "@/components/ui/query-error";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { workflowsApi } from "@/lib/api";
import type { Step } from "@/types";
import { useIsAdmin } from "@/lib/use-current-user";
import TemplateBrowser from "@/components/workflow/TemplateBrowser";

const statusColors: Record<string, string> = {
  draft: "bg-raised text-muted",
  active: "bg-ok/15 text-ok border-ok/40",
  paused: "bg-ochre/10 text-ochre border-ochre/30",
  archived: "bg-raised text-faint",
};

export default function WorkflowsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showNewModal, setShowNewModal] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["workflows"],
    queryFn: () => workflowsApi.list(),
  });

  const workflows = data?.data || [];

  const createMutation = useMutation({
    mutationFn: () =>
      workflowsApi.create({
        name: newName || "Nouveau workflow",
        description: newDescription || null,
        status: "draft",
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      toast.success("Workflow créé");
      setShowNewModal(false);
      setNewName("");
      setNewDescription("");
      if (res.data?.id) {
        router.push(`/dashboard/workflows/${res.data.id}`);
      }
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const isAdmin = useIsAdmin();

  const deleteMutation = useMutation({
    mutationFn: (id: number) => workflowsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      toast.success("Workflow supprimé");
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const cloneMutation = useMutation({
    mutationFn: (id: number) => workflowsApi.clone(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      toast.success("Workflow dupliqué avec succès");
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      const name =
        data.name || data.workflow?.name || "Imported Workflow";
      const description =
        data.description || data.workflow?.description || null;

      // The server owns the import: it creates the workflow, maps step indexes
      // and recreates the connections. Doing it by hand here used to lose every
      // edge, which left an imported workflow with no topology at all.
      const importedSteps = (data.steps || data.workflow?.steps || []) as Record<string, unknown>[];

      const res = await workflowsApi.import({
        name,
        description,
        steps: importedSteps.map((step) => ({
          step_type: (step.step_type || step.type || "action") as Step["step_type"],
          label: (step.label as string) || "",
          config: (step.config as Record<string, unknown>) || {},
          position_x: (step.position_x as number) ?? (step.position as { x?: number })?.x ?? 250,
          position_y: (step.position_y as number) ?? (step.position as { y?: number })?.y ?? 0,
        })),
        connections: (data.connections || []) as {
          source_step_index: number;
          target_step_index: number;
          type?: "success" | "error";
        }[],
      });

      const workflowId = res.data.id;

      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      toast.success("Workflow importé avec succès");
      router.push(`/dashboard/workflows/${workflowId}`);
    } catch (err) {
      toast.error(
        "Erreur lors de l'import: " +
          (err instanceof Error ? err.message : "Fichier invalide")
      );
    }

    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const filtered = workflows.filter((w) =>
    w.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-paper">Workflows</h1>
          <p className="text-sm text-faint mt-1">
            Gérez vos automatisations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="border-rule-strong text-paper hover:bg-raised"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4 mr-2" />
            Importer
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={handleImport}
          />
          <Button
            className="bg-signal hover:bg-signal"
            onClick={() => setShowTemplates(true)}
          >
            <Plus className="h-4 w-4 mr-2" />
            + Créer
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-faint" />
        <Input
          placeholder="Rechercher un workflow..."
          className="pl-9 bg-surface border-rule text-paper placeholder:text-faint"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Loading state */}
      {isLoading ? (
        <div className="text-center py-12 text-faint">Chargement...</div>
      ) : isError ? (
        <QueryError what="Les workflows" onRetry={() => refetch()} />
      ) : (
        /* List */
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <Card className="border-rule bg-surface p-12 text-center">
              <Workflow className="h-12 w-12 text-faint mx-auto mb-4" />
              <h3 className="text-lg font-medium text-muted mb-2">
                Aucun workflow
              </h3>
              <p className="text-sm text-faint mb-4">
                Créez votre premier workflow pour commencer
              </p>
              <Button
                className="bg-signal hover:bg-signal"
                onClick={() => setShowTemplates(true)}
              >
                <Plus className="h-4 w-4 mr-2" />
                Créer un workflow
              </Button>
            </Card>
          ) : (
            filtered.map((wf) => (
              <Link
                key={wf.id}
                href={`/dashboard/workflows/${wf.id}`}
                className="block"
              >
                <Card className="border-rule bg-surface p-4 hover:bg-raised/50 transition-colors">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-none bg-signal/10 border border-signal/20">
                        <Workflow className="h-5 w-5 text-signal-text" />
                      </div>
                      <div>
                        <p className="font-medium text-paper">{wf.name}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <Badge
                            variant="outline"
                            className={`text-xs ${statusColors[wf.status] || statusColors.draft}`}
                          >
                            {wf.status}
                          </Badge>
                          {wf.tags?.map((tag) => (
                            <Badge
                              key={tag}
                              variant="outline"
                              className="text-xs border-rule-strong text-faint"
                            >
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-faint">
                        {new Date(wf.updated_at).toLocaleDateString()}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-faint"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="bg-surface border-rule text-paper">
                          <DropdownMenuItem
                            onClick={() => router.push(`/dashboard/workflows/${wf.id}`)}
                          >
                            Ouvrir
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.preventDefault();
                              cloneMutation.mutate(wf.id);
                            }}
                          >
                            <Copy className="h-3.5 w-3.5 mr-2" />
                            Dupliquer
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={async (e) => {
                              e.preventDefault();
                              try {
                                const res = await workflowsApi.get(wf.id);
                                const workflow = res.data;
                                // Also fetch steps
                                const stepsRes = await fetch(
                                  `${
                                    process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api"
                                  }/workflows/${wf.id}/steps`
                                );
                                const stepsData = (await stepsRes.json()) as {
                                  data?: Step[];
                                };
                                const exportData = {
                                  name: workflow.name,
                                  description: workflow.description,
                                  status: workflow.status,
                                  steps: (stepsData.data || []).map((s) => ({
                                    step_type: s.step_type,
                                    label: s.label,
                                    config: s.config,
                                    position_x: s.position_x,
                                    position_y: s.position_y,
                                  })),
                                };
                                const blob = new Blob(
                                  [JSON.stringify(exportData, null, 2)],
                                  { type: "application/json" }
                                );
                                const url = URL.createObjectURL(blob);
                                const a = window.document.createElement("a");
                                a.href = url;
                                a.download = `${workflow.name.replace(/\s+/g, "_")}.json`;
                                a.click();
                                URL.revokeObjectURL(url);
                                toast.success("Workflow exporté");
                              } catch {
                                toast.error("Erreur lors de l'export");
                              }
                            }}
                          >
                            <Download className="h-3.5 w-3.5 mr-2" />
                            Exporter
                          </DropdownMenuItem>
                          {isAdmin && (
                            <DropdownMenuItem
                              className="text-brick"
                              onClick={(e) => {
                                e.preventDefault();
                                if (confirm("Archiver ce workflow ?")) {
                                  deleteMutation.mutate(wf.id);
                                }
                              }}
                            >
                              Archiver
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </Card>
              </Link>
            ))
          )}
        </div>
      )}

      {/* Template browser */}
      <TemplateBrowser
        open={showTemplates}
        onOpenChange={setShowTemplates}
      />

      {/* New workflow modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <Card className="w-full max-w-md border-rule bg-surface p-6">
            <h2 className="text-lg font-semibold text-paper mb-4">
              Nouveau workflow
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-muted mb-1" htmlFor="workflow-name">
                  Nom
                </label>
                <Input
                  id="workflow-name"
                  className="bg-raised border-rule-strong text-paper"
                  placeholder="Mon workflow"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-muted mb-1" htmlFor="workflow-description">
                  Description (optionnelle)
                </label>
                <textarea
                  id="workflow-description"
                  className="w-full rounded-none border border-rule-strong bg-raised px-3 py-2 text-sm text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal min-h-[60px] resize-y"
                  placeholder="Description..."
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  className="text-muted"
                  onClick={() => setShowNewModal(false)}
                >
                  Annuler
                </Button>
                <Button
                  className="bg-signal hover:bg-signal"
                  onClick={() => createMutation.mutate()}
                  disabled={createMutation.isPending}
                >
                  {createMutation.isPending ? "Création..." : "Créer"}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
