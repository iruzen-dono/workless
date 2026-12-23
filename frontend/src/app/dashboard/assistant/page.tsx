"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { assistantApi } from "@/lib/api";
import type { AssistantMessage } from "@/types";
import { Button } from "@/components/ui/button";
import { Masthead } from "@/components/shell/masthead";
import { AssistantSettingsPanel } from "@/components/assistant-settings";
import Link from "next/link";
import { Bot, CheckCircle2, CornerDownLeft, Loader2, Send, SlidersHorizontal, Trash2, User, Zap } from "lucide-react";
import { toast } from "sonner";

/**
 * The Assistant section: the agent, with this workspace in front of it.
 *
 * The backend builds the prompt (workspace, workflows, recent runs, history) and
 * keeps the conversation; this page is a surface, not a brain. It says so when
 * the instance has the feature off, instead of failing silently on send.
 */
export default function AssistantPage() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  // Clearing deletes the whole thread: one click is not enough.
  const [confirmClear, setConfirmClear] = useState(false);
  // Which engine powers the Assistant (instance env, agent, provider key).
  const [showSettings, setShowSettings] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["assistant"],
    queryFn: () => assistantApi.list(),
  });

  const messages = data?.data ?? [];
  const enabled = data?.meta.enabled ?? false;
  const usage = data?.meta.usage;

  // The answer as it is written. Empty until the first delta — an agent
  // transport never sends one, so the "réfléchit" bubble stays for it.
  const [streamText, setStreamText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<(() => void) | null>(null);

  const ask = (content: string) => {
    if (content.trim() === "" || streaming) return;

    setDraft("");
    setStreamText("");
    setStreaming(true);

    abortRef.current = assistantApi.stream(content, {
      onDelta: (text) => setStreamText((previous) => previous + text),
      onDone: () => {
        setStreaming(false);
        setStreamText("");
        queryClient.invalidateQueries({ queryKey: ["assistant"] });
      },
      onError: (message) => {
        setStreaming(false);
        setStreamText("");
        toast.error("Erreur: " + message);
      },
    });
  };

  useEffect(() => () => abortRef.current?.(), []);

  const clear = useMutation({
    mutationFn: () => assistantApi.clear(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assistant"] });
      toast.success("Conversation effacée.");
    },
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streaming, streamText]);

  const submit = () => {
    const content = draft.trim();
    if (content === "" || streaming) return;
    ask(content);
  };

  const suggestions = [
    "Quels workflows sont actifs ?",
    "Pourquoi la dernière exécution a-t-elle échoué ?",
    "Lance le premier workflow et dis-moi ce qui se passe.",
  ];

  return (
    <div className="flex h-full flex-col">
      <Masthead
        index="02 — sommaire"
        title="Assistant"
        description="Branché sur ce workspace : il lit les workflows et les exécutions, et il agit quand on le lui demande — lancer, annuler, changer un statut — chaque action vérifiée puis montrée en carte."
        meta={
          <div className="flex items-center gap-2">
            {usage && usage.measured > 0 && (
              <span
                className="text-[11px] text-faint"
                title={`Total de ce workspace, ${usage.measured} réponse(s) mesurée(s)`}
              >
                {usage.tokens_in.toLocaleString("fr-FR")} + {usage.tokens_out.toLocaleString("fr-FR")} tokens
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              className={showSettings ? "text-paper" : "text-muted hover:text-paper"}
              onClick={() => setShowSettings((open) => !open)}
            >
              <SlidersHorizontal className="mr-2 h-4 w-4" />
              Moteur
            </Button>
            {messages.length > 0 && (
              <>
                {confirmClear && (
                  <Button variant="ghost" size="sm" className="text-muted" onClick={() => setConfirmClear(false)}>
                    Annuler
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className={confirmClear ? "text-brick hover:text-brick" : "text-muted hover:text-brick"}
                  onClick={() => {
                    if (!confirmClear) {
                      setConfirmClear(true);
                      return;
                    }
                    setConfirmClear(false);
                    clear.mutate();
                  }}
                  disabled={clear.isPending}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {confirmClear ? "Confirmer l'effacement" : "Effacer"}
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto px-6 py-6">
        {showSettings && (
          <div className="mx-auto mb-4 max-w-3xl">
            <AssistantSettingsPanel />
          </div>
        )}

        {isLoading && (
          <div className="flex items-center gap-2 text-sm text-faint">
            <Loader2 className="h-4 w-4 animate-spin" />
            Chargement…
          </div>
        )}

        {isError && (
          <p className="text-sm text-brick">
            Impossible de charger la conversation : {error?.message}
          </p>
        )}

        {!isLoading && !enabled && (
          <div className="max-w-2xl rounded-none border border-ochre/40 bg-ochre/10 p-4">
            <p className="text-sm text-ochre">
              L&apos;Assistant est désactivé sur cette instance.
            </p>
            <p className="mt-2 text-sm text-muted">
              Il faut le binaire de l&apos;agent (ou un endpoint compatible) et deux variables :
            </p>
            <pre className="mt-2 bg-surface px-3 py-2 text-xs text-paper">
              {`WORKLESS_AGENT_ENABLED=true\nWORKLESS_ASSISTANT_ENABLED=true\nWORKLESS_AGENT_BINARY=hermes   # ou "php wrapper.php"`}
            </pre>
            <p className="mt-2 text-xs text-faint">
              Dans le conteneur Docker, utilisez le transport HTTP :{" "}
              <span className="font-mono">WORKLESS_AGENT_BINARY</span> n&apos;y existe pas.
            </p>
            <p className="mt-3 text-xs text-muted">
              Un workspace peut aussi brancher son propre moteur :{" "}
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="text-paper underline decoration-signal-text underline-offset-2 hover:text-signal-text"
              >
                Agent IA ou clé API
              </button>
              .
            </p>
          </div>
        )}

        {messages.length === 0 && enabled && (
          <div className="max-w-2xl">
            <p className="text-sm text-muted">
              Pose une question sur ce workspace. L&apos;agent reçoit ses workflows, ses cinq
              dernières exécutions et leur erreur, sans que tu aies à copier quoi que ce soit.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => ask(suggestion)}
                  className="rounded-none border border-rule-strong px-3 py-1.5 text-xs text-paper hover:border-signal/60 hover:text-paper"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mx-auto max-w-3xl space-y-4">
          {messages.map((message) =>
            message.role === "action" ? (
              <ActionCard key={message.id} message={message} />
            ) : (
              <Bubble key={message.id} message={message} />
            )
          )}

          {streaming && (
            <div className="flex items-start gap-3">
              <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-none bg-signal/15">
                <Bot className="h-4 w-4 text-signal-text" />
              </div>
              {streamText ? (
                <div className="whitespace-pre-wrap rounded-none border border-rule bg-surface px-4 py-3 text-sm leading-relaxed text-paper">
                  {streamText}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-none border border-rule bg-surface px-4 py-3 text-sm text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  L&apos;agent réfléchit…
                </div>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="border-t border-rule px-6 py-4">
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <textarea
            className="min-h-[44px] flex-1 resize-y rounded-none border border-rule-strong bg-surface px-3 py-2 text-sm text-paper placeholder:text-faint focus:outline-none focus:ring-1 focus:border-signal disabled:opacity-50"
            placeholder={
              enabled ? "Écris ta question… (Entrée pour envoyer)" : "Assistant désactivé"
            }
            value={draft}
            disabled={!enabled || streaming}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
          />
          <Button onClick={submit} disabled={!enabled || streaming || draft.trim() === ""}>
            {streaming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span className="ml-2 hidden sm:inline">Envoyer</span>
          </Button>
        </div>
        <p className="mx-auto mt-2 flex max-w-3xl items-center gap-1 text-xs text-faint">
          <CornerDownLeft className="h-3 w-3" />
          Entrée envoie, Maj+Entrée revient à la ligne.
        </p>
      </div>
    </div>
  );
}

/**
 * What Workless did, not what the agent said it would do.
 *
 * The card is rendered from the stored outcome (`data`), so a run that started
 * shows its id and a link, and a refusal shows why — the conversation cannot be
 * more optimistic than the database.
 */
function ActionCard({ message }: { message: AssistantMessage }) {
  const ok = message.data?.ok === true;

  return (
    <div
      className={`flex items-start gap-3 rounded-none border px-4 py-3 ${
        ok ? "border-ok/30 bg-ok/8" : "border-brick/40 bg-brick/8"
      }`}
    >
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-none ${
          ok ? "bg-ok/15" : "bg-brick/12"
        }`}
      >
        {ok ? (
          <CheckCircle2 className="h-4 w-4 text-ok" />
        ) : (
          <Zap className="h-4 w-4 text-brick" />
        )}
      </div>

      <div className="min-w-0">
        <p className={`text-sm ${ok ? "text-ok" : "text-brick"}`}>{message.content}</p>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
          {message.data?.action && (
            <span className="font-mono text-muted">{message.data.action}</span>
          )}
          {message.data?.execution_id !== undefined && (
            <Link
              href={`/dashboard/executions/${message.data.execution_id}`}
              className="text-paper underline decoration-signal-text underline-offset-2 hover:text-signal-text"
            >
              Voir l&apos;exécution #{message.data.execution_id}
            </Link>
          )}
          {message.data?.workflow_id !== undefined && (
            <Link
              href={`/dashboard/workflows/${message.data.workflow_id}`}
              className="text-paper underline decoration-signal-text underline-offset-2 hover:text-signal-text"
            >
              Workflow#{message.data.workflow_id}
            </Link>
          )}
          {message.data?.error && <span className="font-mono text-brick">{message.data.error}</span>}
        </div>
      </div>
    </div>
  );
}

function Bubble({ message }: { message: AssistantMessage }) {
  const isUser = message.role === "user";

  return (
    <div className={`flex items-start gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-none ${
          isUser ? "bg-raised" : "bg-signal/15"
        }`}
      >
        {isUser ? (
          <User className="h-4 w-4 text-muted" />
        ) : (
          <Bot className="h-4 w-4 text-signal-text" />
        )}
      </div>

      <div className={`max-w-[85%] ${isUser ? "text-right" : ""}`}>
        <div
          className={`whitespace-pre-wrap rounded-none border px-4 py-3 text-sm leading-relaxed ${
            isUser
              ? "border-rule-strong bg-raised text-paper"
              : message.error
                ? "border-brick/40 bg-brick/8 text-brick"
                : "border-rule bg-surface text-paper"
          }`}
        >
          {message.content}
        </div>
        {!isUser && (
          <p className="mt-1 text-[11px] text-faint">
            {message.transport ? `${message.transport} · ` : ""}
            {message.duration_ms !== null ? `${(message.duration_ms / 1000).toFixed(1)} s` : ""}
            {message.tokens_in != null && message.tokens_out != null
              ? ` · ${message.tokens_in} + ${message.tokens_out} tokens`
              : ""}
          </p>
        )}
      </div>
    </div>
  );
}
