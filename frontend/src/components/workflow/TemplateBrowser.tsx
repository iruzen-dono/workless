"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Activity, Bell, Clock, Database, Rocket, Send, ShieldCheck, Tv, Workflow, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { templatesApi } from "@/lib/api";

const ICONS: Record<string, React.ReactNode> = {
  Zap: <Zap className="h-6 w-6" />,
  Clock: <Clock className="h-6 w-6" />,
  Workflow: <Workflow className="h-6 w-6" />,
  Activity: <Activity className="h-6 w-6" />,
  Rocket: <Rocket className="h-6 w-6" />,
  Send: <Send className="h-6 w-6" />,
  Tv: <Tv className="h-6 w-6" />,
  ShieldCheck: <ShieldCheck className="h-6 w-6" />,
  Database: <Database className="h-6 w-6" />,
  Bell: <Bell className="h-6 w-6" />,
};

export default function TemplateBrowser({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["templates"],
    queryFn: templatesApi.list,
    enabled: open,
  });

  const instantiate = useMutation({
    mutationFn: (key: string) => templatesApi.instantiate(key),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["workflows"] });
      toast.success("Workflow créé à partir du template");
      onOpenChange(false);
      router.push(`/dashboard/workflows/${result.data.id}`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!open) return null;

  const templates = data?.data ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-none border border-rule bg-ground p-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-paper">Créer à partir d&apos;un template</h2>
            <p className="mt-1 text-sm text-faint">
              Un workflow complet (étapes + connexions) prêt à configurer.
            </p>
          </div>
          <Button
            variant="ghost"
            className="text-faint hover:text-paper"
            onClick={() => onOpenChange(false)}
          >
            ✕
          </Button>
        </div>

        {isLoading ? (
          <p className="p-6 text-sm text-faint">Chargement…</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => (
              <Card
                key={template.key}
                className="flex flex-col border-rule bg-surface p-4 transition-colors hover:bg-raised/50"
              >
                <div className="mb-3 flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-none border border-signal/20 bg-signal/10 text-signal-text">
                    {ICONS[template.icon] || <Workflow className="h-6 w-6" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium leading-tight text-paper">{template.name}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-faint">{template.description}</p>
                  </div>
                </div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="border-rule-strong text-xs text-faint">
                    {template.steps} étapes
                  </Badge>
                  <Badge variant="outline" className="border-violet-700/50 text-xs text-signal-text">
                    {template.category}
                  </Badge>
                </div>
                <div className="mt-auto">
                  <Button
                    size="sm"
                    className="w-full bg-signal text-xs hover:bg-signal"
                    disabled={instantiate.isPending}
                    onClick={() => instantiate.mutate(template.key)}
                  >
                    {instantiate.isPending && instantiate.variables === template.key
                      ? "Création…"
                      : "Utiliser ce template"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
