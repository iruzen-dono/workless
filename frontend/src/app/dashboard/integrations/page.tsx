"use client";

import { useState } from "react";
import { Mail, Globe, MessageCircle, ExternalLink } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Masthead, MetaItem } from "@/components/shell/masthead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { QueryError } from "@/components/ui/query-error";
import { toast } from "sonner";
import { integrationsApi } from "@/lib/api";
import { useIsAdmin } from "@/lib/use-current-user";
import { X } from "lucide-react";

interface IntegrationField {
  key: string;
  label: string;
  type: string;
  placeholder?: string;
}

const integrationDefs = [
  {
    type: "discord",
    label: "Discord",
    description: "Envoyer et recevoir des messages Discord",
    icon: MessageCircle,
    color: "bg-ok/10 text-ok border-ok/25",
    fields: [
      { key: "webhook_url", label: "Webhook URL", type: "text", placeholder: "https://discord.com/api/webhooks/..." },
    ],
  },
  {
    type: "telegram",
    label: "Telegram",
    description: "Bot Telegram pour notifications",
    icon: MessageCircle,
    color: "bg-ochre/10 text-ochre border-ochre/25",
    fields: [
      { key: "bot_token", label: "Bot Token", type: "text", placeholder: "Votre token Telegram" },
      { key: "chat_id", label: "Chat ID", type: "text", placeholder: "@username ou -123456" },
    ],
  },
  {
    type: "slack",
    label: "Slack",
    description: "Notifications Slack via Webhook",
    icon: MessageCircle,
    color: "bg-brick-deep/10 text-brick border-brick/20",
    fields: [
      { key: "webhook_url", label: "Webhook URL", type: "text", placeholder: "https://hooks.slack.com/services/..." },
    ],
  },
  {
    type: "smtp",
    label: "Email (SMTP)",
    description: "Serveur SMTP pour envoi d'emails",
    icon: Mail,
    color: "bg-signal/10 text-signal-text border-signal/25",
    fields: [
      { key: "host", label: "SMTP Host", type: "text", placeholder: "smtp.gmail.com" },
      { key: "port", label: "Port", type: "text", placeholder: "587" },
      { key: "username", label: "Username", type: "text", placeholder: "user@gmail.com" },
      { key: "password", label: "Password", type: "password", placeholder: "••••••••" },
    ],
  },
  {
    type: "imap",
    label: "Email (IMAP, lecture)",
    description: "Lire la boîte avec le même mot de passe d'application que l'envoi",
    icon: Mail,
    color: "bg-signal/10 text-signal-text border-signal/20",
    fields: [
      { key: "host", label: "Serveur IMAP", type: "text", placeholder: "imap.gmail.com" },
      { key: "port", label: "Port", type: "text", placeholder: "993" },
      { key: "username", label: "Utilisateur", type: "text", placeholder: "user@gmail.com" },
      { key: "password", label: "Mot de passe d'application", type: "password", placeholder: "••••••••" },
      { key: "encryption", label: "Chiffrement", type: "text", placeholder: "ssl" },
    ],
  },
  {
    type: "http",
    label: "HTTP / Webhook",
    description: "Webhook entrant personnalisé",
    icon: Globe,
    color: "bg-muted/10 text-muted border-rule-strong",
    fields: [
      { key: "name", label: "Name", type: "text", placeholder: "Mon webhook" },
    ],
  },
];

export default function IntegrationsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useIsAdmin();
  const [connectModal, setConnectModal] = useState<{ type: string; label: string; fields: IntegrationField[] } | null>(null);
  const [config, setConfig] = useState<Record<string, string>>({});

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => integrationsApi.list(),
  });

  const integrations = data?.data || [];

  const connectMutation = useMutation({
    mutationFn: () => {
      if (!connectModal) throw new Error("No integration selected");
      return integrationsApi.connect(connectModal.type, config);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
      toast.success("Intégration connectée");
      setConnectModal(null);
      setConfig({});
    },
    onError: (err: Error) => {
      toast.error("Erreur: " + err.message);
    },
  });

  const openConnectModal = (def: typeof integrationDefs[0]) => {
    setConnectModal({ type: def.type, label: def.label, fields: def.fields });
    setConfig({});
  };

  const connectedTypes = integrations.map((i) => i.type);

  return (
    <div className="p-6 space-y-6">
      <Masthead
        index="07 — système"
        title="Intégrations"
        description="Les services que les étapes peuvent appeler, et l'état de chaque connexion."
        meta={<MetaItem label="connectées" value={isError ? "—" : `${connectedTypes.length} / ${integrations.length}`} />}
      />

      {/* Loading */}
      {isLoading ? (
        <div className="text-center py-12 text-faint">Chargement...</div>
      ) : isError ? (
        // A failed read is not "nothing is connected": the grid below would mark
        // every existing integration as absent (#158).
        <QueryError what="Les intégrations" onRetry={() => refetch()} />
      ) : (
        /* Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {integrationDefs.map((def) => {
            const isConnected = connectedTypes.includes(def.type);
            const Icon = def.icon;
            return (
              <Card
                key={def.type}
                className={`border-rule bg-surface p-5 hover:bg-raised/50 transition-colors ${
                  isConnected ? "ring-1 ring-ok/30" : ""
                }`}
              >
                <div className="flex items-start justify-between mb-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-none border ${def.color}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  {isConnected && (
                    <Badge className="bg-ok/15 text-ok border-ok/40 text-xs">
                      Connecté
                    </Badge>
                  )}
                </div>
                <h3 className="font-semibold text-paper mb-1">{def.label}</h3>
                <p className="text-sm text-faint mb-4">{def.description}</p>
                <Button
                  variant={isConnected ? "outline" : "default"}
                  size="sm"
                  className={
                    isConnected
                      ? "border-rule-strong text-paper hover:bg-raised"
                      : "bg-signal hover:bg-signal"
                  }
                  onClick={() => openConnectModal(def)}
                  disabled={!isAdmin}
                  title={isAdmin ? undefined : "Réservé aux administrateurs de l'espace"}
                >
                  {isConnected ? (
                    <>
                      <ExternalLink className="h-3.5 w-3.5 mr-1" />
                      Reconfigurer
                    </>
                  ) : (
                    "Connecter"
                  )}
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      {/* Connect modal */}
      {connectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <Card className="w-full max-w-md border-rule bg-surface p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-paper">
                Connecter {connectModal.label}
              </h2>
              <button
                onClick={() => setConnectModal(null)}
                className="text-faint hover:text-paper"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4">
              {connectModal.fields.map((field) => (
                <div key={field.key}>
                  <label className="block text-sm font-medium text-muted mb-1" htmlFor={`integration-${field.key}`}>
                    {field.label}
                  </label>
                  <Input
                    id={`integration-${field.key}`}
                    type={field.type || "text"}
                    className="bg-raised border-rule-strong text-paper placeholder:text-faint"
                    placeholder={field.placeholder}
                    value={config[field.key] || ""}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                  />
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="ghost"
                  className="text-muted"
                  onClick={() => setConnectModal(null)}
                >
                  Annuler
                </Button>
                <Button
                  className="bg-signal hover:bg-signal"
                  onClick={() => connectMutation.mutate()}
                  disabled={connectMutation.isPending}
                >
                  {connectMutation.isPending ? "Connexion..." : "Connecter"}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
