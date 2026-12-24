import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Bot,
  CheckCircle2,
  CornerDownLeft,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  TriangleAlert,
  User,
  X,
  Zap,
} from "lucide-react";
import { assistantApi, ApiError } from "../lib/api";
import type {
  AssistantBackend,
  AssistantMessage,
  AssistantSettings,
  AssistantSettingsPayload,
} from "../lib/types";
import { getUser } from "../lib/session";
import { fmtDate, fmtDuration, fmtRelative } from "../lib/format";
import { Empty, ErrorCard, PageHeader } from "../components/ui";

const SUGGESTIONS = [
  "Quels workflows sont actifs ?",
  "Pourquoi la dernière exécution a-t-elle échoué ?",
  "Lance le premier workflow et dis-moi ce qui se passe.",
];

const BACKENDS: { value: AssistantBackend; label: string; hint: string }[] = [
  { value: "env", label: "Instance", hint: "La configuration de l'instance (WORKLESS_AGENT_*, WORKLESS_ASSISTANT_ENABLED)." },
  { value: "agent", label: "Agent IA", hint: "Un agent local (Hermes, Claude Code) ou un bridge HTTP." },
  { value: "api", label: "Clé API", hint: "Un fournisseur (Claude, GPT, Gemini) payé par ce workspace." },
];

const AGENT_KINDS: { value: AssistantSettings["agent"]["kind"]; label: string }[] = [
  { value: "hermes", label: "Hermes (CLI)" },
  { value: "claude_code", label: "Claude Code (CLI)" },
  { value: "http", label: "Endpoint HTTP (bridge)" },
];

const API_PROVIDERS: { value: AssistantSettings["api"]["provider"]; label: string }[] = [
  { value: "anthropic", label: "Claude — Anthropic" },
  { value: "openai", label: "GPT — OpenAI" },
  { value: "gemini", label: "Gemini — Google" },
  { value: "custom", label: "Custom — compatible OpenAI" },
];

const MODEL_PLACEHOLDER: Record<string, string> = {
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  custom: "le nom exact exposé par le serveur",
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Erreur inconnue.";
}

/** The Assistant section: the agent, with this workspace in front of it. */
export default function Assistant() {
  const qc = useQueryClient();

  const [draft, setDraft] = useState("");
  // Clearing deletes the whole thread: one click is not enough.
  const [confirmClear, setConfirmClear] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [streamText, setStreamText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const abortRef = useRef<(() => void) | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const conversation = useQuery({
    queryKey: ["assistant"],
    queryFn: () => assistantApi.list(),
  });

  const messages = conversation.data?.data ?? [];
  const enabled = conversation.data?.meta.enabled ?? false;
  const usage = conversation.data?.meta.usage;

  const clear = useMutation({
    mutationFn: () => assistantApi.clear(),
    onSuccess: () => {
      setSendError(null);
      setConfirmClear(false);
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });

  // Stop reading if the page goes away mid-answer.
  useEffect(() => () => abortRef.current?.(), []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
  }, [messages.length, streaming, streamText, pendingQuestion]);

  const ask = (content: string) => {
    const text = content.trim();
    if (text === "" || streaming || !enabled) return;

    setDraft("");
    setSendError(null);
    setStreamText("");
    setPendingQuestion(text);
    setStreaming(true);

    abortRef.current = assistantApi.stream(text, {
      onDelta: (chunk) => setStreamText((previous) => previous + chunk),
      onDone: () => {
        // Keep the streamed text on screen until the stored exchange replaces it.
        setStreaming(false);
        void qc.invalidateQueries({ queryKey: ["assistant"] }).finally(() => {
          setStreamText("");
          setPendingQuestion(null);
        });
      },
      onError: (message) => {
        setStreaming(false);
        setStreamText("");
        setPendingQuestion(null);
        setSendError(message);
      },
    });
  };

  const stop = () => {
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(false);
    setStreamText("");
    setPendingQuestion(null);
    // The server finishes the exchange even when the client hangs up: look again.
    void qc.invalidateQueries({ queryKey: ["assistant"] });
    window.setTimeout(() => {
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    }, 2500);
  };

  const toggleSettings = () => setShowSettings((current) => !current);
  const openSettings = () => setShowSettings(true);

  // The answer stays on screen while the invalidated conversation reloads, so
  // the exchange does not blink out between the stream and the stored copy.
  const showAnswer = streaming || (pendingQuestion !== null && streamText !== "");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - var(--titlebar-h) - 72px)",
        minHeight: 440,
      }}
    >
      <PageHeader
        eyebrow="02 — moteur"
        title="Assistant"
        actions={
          <>
            {usage && usage.measured > 0 && (
              <span
                style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--faint)" }}
                title={`Total de ce workspace, ${usage.measured} réponse(s) mesurée(s)`}
              >
                {usage.tokens_in.toLocaleString("fr-FR")} + {usage.tokens_out.toLocaleString("fr-FR")} tokens
              </span>
            )}
            <button
              className={showSettings ? "btn sm" : "btn sm ghost"}
              onClick={toggleSettings}
              aria-expanded={showSettings}
            >
              <SlidersHorizontal size={12} /> Moteur
            </button>
            {messages.length > 0 && (
              <>
                {confirmClear && (
                  <button className="btn ghost sm" onClick={() => setConfirmClear(false)}>
                    Annuler
                  </button>
                )}
                <button
                  className={confirmClear ? "btn sm danger" : "btn sm ghost"}
                  style={confirmClear ? undefined : { color: "var(--brick)" }}
                  disabled={clear.isPending}
                  onClick={() => {
                    if (!confirmClear) {
                      setConfirmClear(true);
                      return;
                    }
                    setConfirmClear(false);
                    clear.mutate();
                  }}
                >
                  <Trash2 size={12} />
                  {confirmClear ? "Confirmer l'effacement" : "Effacer"}
                </button>
              </>
            )}
          </>
        }
      >
        Branché sur ce workspace : il lit les workflows et les exécutions, et il agit quand on le lui demande — chaque
        action est vérifiée puis montrée en carte.
      </PageHeader>

      {clear.isError && (
        <div style={{ marginBottom: 10 }}>
          <ErrorCard message={`Effacement impossible : ${errorText(clear.error)}`} />
        </div>
      )}

      <div style={{ display: "flex", gap: 16, flex: 1, minHeight: 0, alignItems: "stretch" }}>
        <div
          className="card"
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 18px" }}>
            {conversation.isLoading && (
              <div
                style={{
                  maxWidth: 760,
                  margin: "0 auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }}
              >
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "flex-start",
                      justifyContent: index === 1 ? "flex-end" : "flex-start",
                    }}
                  >
                    {index !== 1 && (
                      <div
                        className="skeleton"
                        style={{ width: 26, height: 26, borderRadius: "var(--r-sm)", flexShrink: 0 }}
                      />
                    )}
                    <div
                      className="skeleton"
                      style={{
                        height: index === 2 ? 64 : 44,
                        width: index === 1 ? "44%" : index === 2 ? "72%" : "58%",
                        borderRadius: "var(--r-md)",
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            {conversation.isError && (
              <div style={{ maxWidth: 760, margin: "0 auto 12px" }}>
                <ErrorCard message={`Conversation illisible : ${errorText(conversation.error)}`} />
              </div>
            )}

            {conversation.data && !enabled && (
              <div
                className="card"
                style={{
                  maxWidth: 760,
                  margin: "0 auto 16px",
                  padding: 14,
                  borderColor: "var(--ochre)",
                  background: "var(--ochre-soft)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    color: "var(--ochre)",
                    fontSize: 12.5,
                  }}
                >
                  <TriangleAlert size={14} />
                  <strong>L&apos;Assistant est désactivé sur cette instance.</strong>
                </div>
                <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 8 }}>
                  Il faut le binaire de l&apos;agent (ou un endpoint compatible) et deux variables :
                </p>
                <pre
                  className="mono"
                  style={{
                    marginTop: 8,
                    padding: "8px 10px",
                    borderRadius: "var(--r-sm)",
                    background: "var(--ground)",
                    border: "1px solid var(--rule)",
                    fontSize: 11,
                    overflowX: "auto",
                  }}
                >
                  {"WORKLESS_AGENT_ENABLED=true\nWORKLESS_ASSISTANT_ENABLED=true\nWORKLESS_AGENT_BINARY=hermes   # ou \"php wrapper.php\""}
                </pre>
                <p style={{ color: "var(--faint)", fontSize: 11, marginTop: 8 }}>
                  Dans le conteneur Docker, utilisez le transport HTTP :{" "}
                  <span className="mono">WORKLESS_AGENT_BINARY</span> n&apos;y existe pas.
                </p>
                <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 10 }}>
                  Un workspace peut aussi brancher son propre moteur :{" "}
                  <button className="linkish" onClick={openSettings}>
                    Agent IA ou clé API
                  </button>
                  .
                </p>
              </div>
            )}

            {enabled && messages.length === 0 && !streaming && pendingQuestion === null && (
              <div style={{ maxWidth: 760, margin: "0 auto" }}>
                <Empty>
                  Aucun échange pour l&apos;instant. Pose une question sur ce workspace : l&apos;agent reçoit ses
                  workflows, ses cinq dernières exécutions et leur erreur, sans que tu aies à copier quoi que ce soit.
                </Empty>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                    gap: 8,
                    marginTop: 4,
                  }}
                >
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="btn"
                      style={{
                        height: "auto",
                        padding: "8px 11px",
                        whiteSpace: "normal",
                        textAlign: "left",
                        justifyContent: "flex-start",
                        lineHeight: 1.45,
                      }}
                      onClick={() => ask(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div
              style={{
                maxWidth: 760,
                margin: "0 auto",
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              {messages.map((message) =>
                message.role === "action" ? (
                  <ActionCard key={message.id} message={message} />
                ) : (
                  <Bubble key={message.id} message={message} />
                )
              )}
              {pendingQuestion !== null && <PendingBubble content={pendingQuestion} />}
              {showAnswer && <StreamingBubble text={streamText} active={streaming} />}
              <div ref={bottomRef} />
            </div>
          </div>

          <div
            style={{
              borderTop: "1px solid var(--rule)",
              padding: "10px 14px 12px",
              background: "var(--surface)",
            }}
          >
            <div style={{ maxWidth: 760, margin: "0 auto" }}>
              {sendError && (
                <div
                  role="alert"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 8,
                    padding: "8px 10px",
                    borderRadius: "var(--r-sm)",
                    border: "1px solid var(--brick)",
                    background: "var(--brick-soft)",
                    color: "var(--brick)",
                    fontSize: 12,
                  }}
                >
                  <span>{sendError}</span>
                  <button
                    className="linkish"
                    style={{ color: "inherit" }}
                    onClick={() => setSendError(null)}
                  >
                    Fermer
                  </button>
                </div>
              )}

              <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
                <textarea
                  className="input"
                  style={{ flex: 1, minWidth: 0, minHeight: 44, maxHeight: 180, fontSize: 13 }}
                  placeholder={enabled ? "Écris ta question… (Entrée pour envoyer)" : "Assistant désactivé"}
                  value={draft}
                  disabled={!enabled || streaming}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      ask(draft);
                    }
                  }}
                  rows={1}
                  aria-label="Ta question à l'assistant"
                />
                {streaming ? (
                  <button className="btn" onClick={stop} title="Interrompre la réponse">
                    <Square size={11} fill="currentColor" /> Arrêter
                  </button>
                ) : (
                  <button
                    className="btn primary"
                    onClick={() => ask(draft)}
                    disabled={!enabled || draft.trim() === ""}
                  >
                    <Send size={13} /> Envoyer
                  </button>
                )}
              </div>
              <p
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  marginTop: 6,
                  color: "var(--faint)",
                  fontSize: 11,
                }}
              >
                <CornerDownLeft size={11} /> Entrée envoie, Maj+Entrée revient à la ligne.
              </p>
            </div>
          </div>
        </div>

        {showSettings && <AssistantSettingsPanel onClose={() => setShowSettings(false)} />}
      </div>
    </div>
  );
}

function Avatar({ user }: { user: boolean }) {
  return (
    <div
      aria-hidden
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 26,
        height: 26,
        flexShrink: 0,
        marginTop: 2,
        borderRadius: "var(--r-sm)",
        border: "1px solid var(--rule)",
        background: user ? "var(--raised)" : "var(--signal-soft)",
        color: user ? "var(--muted)" : "var(--signal)",
      }}
    >
      {user ? <User size={13} /> : <Bot size={13} />}
    </div>
  );
}

function Bubble({ message }: { message: AssistantMessage }) {
  const isUser = message.role === "user";
  const meta: string[] = [];

  if (!isUser) {
    if (message.transport) meta.push(message.transport);
    if (message.duration_ms !== null) meta.push(fmtDuration(message.duration_ms));
    if (message.tokens_in !== null && message.tokens_out !== null) {
      meta.push(`${message.tokens_in} + ${message.tokens_out} tokens`);
    }
    meta.push(fmtRelative(message.created_at));
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        flexDirection: isUser ? "row-reverse" : "row",
      }}
    >
      <Avatar user={isUser} />
      <div
        style={{
          maxWidth: "78%",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: isUser ? "flex-end" : "flex-start",
        }}
      >
        <div
          title={fmtDate(message.created_at)}
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            padding: "9px 12px",
            fontSize: 13,
            lineHeight: 1.58,
            borderRadius: "var(--r-md)",
            border: `1px solid ${
              message.error ? "var(--brick)" : isUser ? "var(--rule-strong)" : "var(--rule)"
            }`,
            background: message.error
              ? "var(--brick-soft)"
              : isUser
                ? "var(--raised)"
                : "var(--ground)",
            color: message.error ? "var(--brick)" : "var(--paper)",
          }}
        >
          {message.content}
          {message.error && (
            <div style={{ marginTop: 6, fontFamily: "var(--mono)", fontSize: 11 }}>{message.error}</div>
          )}
        </div>
        {!isUser && meta.length > 0 && (
          <div style={{ marginTop: 4, fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)" }}>
            {meta.join(" · ")}
          </div>
        )}
      </div>
    </div>
  );
}

function PendingBubble({ content }: { content: string }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flexDirection: "row-reverse" }}>
      <Avatar user />
      <div
        style={{
          maxWidth: "78%",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
        }}
      >
        <div
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            padding: "9px 12px",
            fontSize: 13,
            lineHeight: 1.58,
            borderRadius: "var(--r-md)",
            border: "1px solid var(--rule-strong)",
            background: "var(--raised)",
          }}
        >
          {content}
        </div>
        <div style={{ marginTop: 4, fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)" }}>
          en attente de réponse…
        </div>
      </div>
    </div>
  );
}

function StreamingBubble({ text, active }: { text: string; active: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
      <Avatar user={false} />
      {text ? (
        <div
          style={{
            maxWidth: "78%",
            minWidth: 0,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            padding: "9px 12px",
            fontSize: 13,
            lineHeight: 1.58,
            borderRadius: "var(--r-md)",
            border: "1px solid var(--rule)",
            background: "var(--ground)",
          }}
        >
          {text}
          {active && (
            <span
              style={{
                color: "var(--signal)",
                marginLeft: 2,
                animation: "skeletonPulse 1s ease-in-out infinite",
              }}
            >
              ▍
            </span>
          )}
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "9px 12px",
            borderRadius: "var(--r-md)",
            border: "1px solid var(--rule)",
            background: "var(--ground)",
            fontSize: 12,
            color: "var(--muted)",
          }}
        >
          <div className="spinner" /> L&apos;agent réfléchit…
        </div>
      )}
    </div>
  );
}

/**
 * What Workless did, not what the agent said it would do: the card is rendered
 * from the stored outcome, so a started run shows its link and a refusal says
 * why.
 */
function ActionCard({ message }: { message: AssistantMessage }) {
  const data = message.data;
  const ok = data?.ok === true;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "10px 12px",
        borderRadius: "var(--r-md)",
        border: "1px solid var(--rule)",
        borderLeft: `2px solid ${ok ? "var(--ok)" : "var(--brick)"}`,
        background: ok ? "var(--ok-soft)" : "var(--brick-soft)",
      }}
    >
      <div aria-hidden style={{ marginTop: 1, color: ok ? "var(--ok)" : "var(--brick)", flexShrink: 0 }}>
        {ok ? <CheckCircle2 size={15} /> : <Zap size={15} />}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: 13, color: ok ? "var(--ok)" : "var(--brick)" }}>{message.content}</div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "4px 12px",
            marginTop: 4,
            fontSize: 11,
          }}
        >
          {data?.action && (
            <span style={{ fontFamily: "var(--mono)", color: "var(--muted)" }}>{data.action}</span>
          )}
          {data?.workflow_id !== undefined && (
            <Link to={`/workflows/${data.workflow_id}`}>Workflow #{data.workflow_id}</Link>
          )}
          {data?.execution_id !== undefined && (
            <Link to={`/runs/${data.execution_id}`}>Voir l&apos;exécution #{data.execution_id}</Link>
          )}
          {data?.error && (
            <span style={{ fontFamily: "var(--mono)", color: "var(--brick)" }}>{data.error}</span>
          )}
          <span
            style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--faint)" }}
            title={fmtDate(message.created_at)}
          >
            {fmtRelative(message.created_at)}
          </span>
        </div>
        {data?.params && Object.keys(data.params).length > 0 && (
          <details style={{ marginTop: 6 }}>
            <summary style={{ cursor: "pointer", fontSize: 11, color: "var(--muted)" }}>Paramètres</summary>
            <pre
              className="mono"
              style={{
                marginTop: 4,
                padding: 8,
                borderRadius: "var(--r-sm)",
                background: "var(--surface)",
                border: "1px solid var(--rule)",
                fontSize: 11,
                overflowX: "auto",
              }}
            >
              {JSON.stringify(data.params, null, 2)}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label style={{ display: "block", minWidth: 0 }}>
      <span className="eyebrow" style={{ display: "block", marginBottom: 4 }}>
        {label}
        {hint && <span style={{ textTransform: "none", letterSpacing: 0 }}> {hint}</span>}
      </span>
      {children}
    </label>
  );
}

/**
 * How this workspace powers its Assistant: the instance's env configuration, an
 * agent (Hermes, Claude Code, an HTTP bridge), or a provider key.
 *
 * Keys are write-only: the API answers `has_api_key`, never the value — an
 * empty field keeps the stored one.
 */
function AssistantSettingsPanel({ onClose }: { onClose: () => void }) {
  const query = useQuery({
    queryKey: ["assistant-settings"],
    queryFn: () => assistantApi.settings(),
  });
  const [notice, setNotice] = useState<{ tone: "ok" | "brick"; text: string } | null>(null);

  return (
    <aside
      className="card"
      style={{
        width: 372,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
      aria-label="Moteur de l'assistant"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "8px 10px 8px 14px",
          borderBottom: "1px solid var(--rule)",
        }}
      >
        <span className="eyebrow">Moteur de l&apos;assistant</span>
        <button
          className="btn ghost sm"
          onClick={onClose}
          aria-label="Fermer le panneau moteur"
          title="Fermer"
        >
          <X size={13} />
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 14 }}>
        {query.data && !query.data.data.instance.assistant_enabled && (
          <div
            className="mono"
            style={{
              fontSize: 10.5,
              color: "var(--ochre)",
              padding: "7px 9px",
              marginBottom: 10,
              borderRadius: "var(--r-sm)",
              border: "1px solid var(--ochre)",
              background: "var(--ochre-soft)",
              overflowWrap: "anywhere",
            }}
          >
            WORKLESS_ASSISTANT_ENABLED=false sur l&apos;instance
          </div>
        )}

        {notice && (
          <div
            role={notice.tone === "brick" ? "alert" : "status"}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 10,
              padding: "7px 9px",
              fontSize: 12,
              borderRadius: "var(--r-sm)",
              border: `1px solid ${notice.tone === "brick" ? "var(--brick)" : "var(--ok)"}`,
              background: notice.tone === "brick" ? "var(--brick-soft)" : "var(--ok-soft)",
              color: notice.tone === "brick" ? "var(--brick)" : "var(--ok)",
            }}
          >
            <span>{notice.text}</span>
            <button className="linkish" style={{ color: "inherit" }} onClick={() => setNotice(null)}>
              Fermer
            </button>
          </div>
        )}

        {query.isLoading && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="skeleton" style={{ height: 30 }} />
            <div className="skeleton" style={{ height: 12, width: "72%" }} />
            <div className="skeleton" style={{ height: 64, marginTop: 4 }} />
            <div className="skeleton" style={{ height: 30, width: "48%" }} />
          </div>
        )}
        {query.isError && <ErrorCard message={`Réglages du moteur illisibles : ${errorText(query.error)}`} />}
        {query.data && (
          <SettingsForm
            key={JSON.stringify(query.data.data)}
            settings={query.data.data}
            onNotice={setNotice}
          />
        )}
      </div>
    </aside>
  );
}

function SettingsForm({
  settings,
  onNotice,
}: {
  settings: AssistantSettings;
  onNotice: (notice: { tone: "ok" | "brick"; text: string } | null) => void;
}) {
  const qc = useQueryClient();
  const isAdmin = getUser()?.role === "admin";

  const [backend, setBackend] = useState<AssistantBackend>(settings.backend);
  const [agentKind, setAgentKind] = useState<AssistantSettings["agent"]["kind"]>(settings.agent.kind);
  const [agentBinary, setAgentBinary] = useState(settings.agent.binary);
  const [agentBaseUrl, setAgentBaseUrl] = useState(settings.agent.base_url);
  const [agentModel, setAgentModel] = useState(settings.agent.model);
  const [agentKey, setAgentKey] = useState("");
  const [apiProvider, setApiProvider] = useState<AssistantSettings["api"]["provider"]>(settings.api.provider);
  const [apiModel, setApiModel] = useState(settings.api.model);
  const [apiBaseUrl, setApiBaseUrl] = useState(settings.api.base_url);
  const [apiKey, setApiKey] = useState("");

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["assistant-settings"] });
    void qc.invalidateQueries({ queryKey: ["assistant"] });
  };

  const save = useMutation({
    mutationFn: (payload: AssistantSettingsPayload) => assistantApi.saveSettings(payload),
    onSuccess: () => {
      setAgentKey("");
      setApiKey("");
      onNotice({ tone: "ok", text: "Réglage enregistré." });
      invalidate();
    },
    onError: (err) =>
      onNotice({
        tone: "brick",
        text:
          err instanceof ApiError && err.status === 403
            ? "Seul un admin peut modifier ce réglage."
            : `Enregistrement refusé : ${errorText(err)}`,
      }),
  });

  const reset = useMutation({
    mutationFn: () => assistantApi.resetSettings(),
    onSuccess: () => {
      onNotice({ tone: "ok", text: "Retour à la configuration de l'instance." });
      invalidate();
    },
    onError: (err) =>
      onNotice({
        tone: "brick",
        text:
          err instanceof ApiError && err.status === 403
            ? "Seul un admin peut modifier ce réglage."
            : `Réinitialisation refusée : ${errorText(err)}`,
      }),
  });

  const test = useMutation({
    mutationFn: (payload: AssistantSettingsPayload) => assistantApi.testSettings(payload),
    onSuccess: (res) => {
      const data = res.data;
      onNotice(
        data.ok
          ? {
              tone: "ok",
              text: `Ça répond (${data.transport ?? "?"} · ${data.latency_ms} ms) : ${data.reply ?? ""}`,
            }
          : { tone: "brick", text: `Échec : ${data.error ?? "erreur inconnue"}` }
      );
    },
    onError: (err) =>
      onNotice({
        tone: "brick",
        text:
          err instanceof ApiError && err.status === 403
            ? "Seul un admin peut modifier ce réglage."
            : `Test refusé : ${errorText(err)}`,
      }),
  });

  const buildPayload = (): AssistantSettingsPayload | null => {
    if (backend === "agent" && agentKind === "http" && agentBaseUrl.trim() === "") {
      onNotice({ tone: "brick", text: "L'URL du bridge est requise pour un agent HTTP." });
      return null;
    }
    if (backend === "api" && apiProvider === "custom" && apiBaseUrl.trim() === "") {
      onNotice({ tone: "brick", text: "L'URL de base est requise pour un fournisseur custom." });
      return null;
    }

    const payload: AssistantSettingsPayload = { backend };

    if (backend === "agent") {
      payload.agent = {
        kind: agentKind,
        binary: agentBinary,
        base_url: agentBaseUrl,
        model: agentModel,
        api_key: agentKey,
      };
    }

    if (backend === "api") {
      payload.api = {
        provider: apiProvider,
        api_key: apiKey,
        model: apiModel,
        base_url: apiBaseUrl,
      };
    }

    return payload;
  };

  const submit = () => {
    onNotice(null);
    const payload = buildPayload();
    if (payload !== null) save.mutate(payload);
  };

  const tryEngine = () => {
    onNotice(null);
    const payload = buildPayload();
    if (payload !== null) test.mutate(payload);
  };

  const disabled = !isAdmin || save.isPending || reset.isPending;
  const activeBackend = BACKENDS.find((option) => option.value === backend);

  return (
    <div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 3,
          padding: 3,
          borderRadius: "var(--r-sm)",
          border: "1px solid var(--rule)",
          background: "var(--ground)",
        }}
      >
        {BACKENDS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={backend === option.value ? "btn sm" : "btn sm ghost"}
            style={
              backend === option.value
                ? {
                    width: "100%",
                    height: 26,
                    borderColor: "var(--signal)",
                    background: "var(--signal-soft)",
                    color: "var(--signal)",
                  }
                : { width: "100%", height: 26 }
            }
            aria-pressed={backend === option.value}
            disabled={!isAdmin}
            onClick={() => {
              setBackend(option.value);
              onNotice(null);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 11, marginTop: 6, lineHeight: 1.5 }}>
        {activeBackend?.hint}
      </p>

      {backend === "env" && (
        <p style={{ color: "var(--muted)", fontSize: 12, lineHeight: 1.6, marginTop: 12 }}>
          L&apos;instance décide : agent « {settings.instance.provider} »{" "}
          {settings.instance.agent_enabled
            ? "activé (WORKLESS_AGENT_*)."
            : "désactivé (WORKLESS_AGENT_ENABLED=false)."}{" "}
          Choisis « Agent IA » ou « Clé API » pour que ce workspace utilise autre chose.
        </p>
      )}

      {backend === "agent" && (
        <div style={{ marginTop: 12 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 10,
              marginBottom: 10,
            }}
          >
            <Field label="Agent">
              <select
                className="input"
                value={agentKind}
                onChange={(e) => setAgentKind(e.target.value as AssistantSettings["agent"]["kind"])}
                disabled={disabled}
              >
                {AGENT_KINDS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            {agentKind === "http" ? (
              <Field label="URL du bridge">
                <input
                  className="input"
                  placeholder="http://host.docker.internal:8645/v1"
                  value={agentBaseUrl}
                  onChange={(e) => setAgentBaseUrl(e.target.value)}
                  disabled={disabled}
                  spellCheck={false}
                />
              </Field>
            ) : (
              <Field label="Commande">
                <input
                  className="input"
                  placeholder={agentKind === "claude_code" ? "claude" : "hermes"}
                  value={agentBinary}
                  onChange={(e) => setAgentBinary(e.target.value)}
                  disabled={disabled}
                  spellCheck={false}
                />
              </Field>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            <Field label="Modèle" hint="(optionnel)">
              <input
                className="input"
                placeholder="(celui de l'agent)"
                value={agentModel}
                onChange={(e) => setAgentModel(e.target.value)}
                disabled={disabled}
                spellCheck={false}
              />
            </Field>

            {agentKind === "http" && (
              <Field label="Clé du bridge" hint="(optionnel)">
                <input
                  className="input"
                  type="password"
                  autoComplete="off"
                  placeholder={
                    settings.agent.has_api_key
                      ? "•••••• (enregistrée — laisser vide pour garder)"
                      : "BRIDGE_TOKEN du bridge"
                  }
                  value={agentKey}
                  onChange={(e) => setAgentKey(e.target.value)}
                  disabled={disabled}
                />
              </Field>
            )}
          </div>
        </div>
      )}

      {backend === "api" && (
        <div style={{ marginTop: 12 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 10,
              marginBottom: 10,
            }}
          >
            <Field label="Fournisseur">
              <select
                className="input"
                value={apiProvider}
                onChange={(e) => setApiProvider(e.target.value as AssistantSettings["api"]["provider"])}
                disabled={disabled}
              >
                {API_PROVIDERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Modèle">
              <input
                className="input"
                placeholder={MODEL_PLACEHOLDER[apiProvider] ?? ""}
                value={apiModel}
                onChange={(e) => setApiModel(e.target.value)}
                disabled={disabled}
                spellCheck={false}
              />
            </Field>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: apiProvider === "custom" ? "repeat(2, minmax(0, 1fr))" : "1fr",
              gap: 10,
            }}
          >
            <Field label="Clé API">
              <input
                className="input"
                type="password"
                autoComplete="off"
                placeholder={
                  settings.api.has_api_key
                    ? "•••••• (enregistrée — laisser vide pour garder)"
                    : "sk-…"
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={disabled}
              />
            </Field>

            {apiProvider === "custom" && (
              <Field label="URL de base">
                <input
                  className="input"
                  placeholder="http://host.docker.internal:1234/v1"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  disabled={disabled}
                  spellCheck={false}
                />
              </Field>
            )}
          </div>
        </div>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          marginTop: 14,
          paddingTop: 12,
          borderTop: "1px solid var(--rule)",
        }}
      >
        <button className="btn primary" onClick={submit} disabled={disabled}>
          {save.isPending ? "Enregistrement…" : "Enregistrer"}
        </button>

        <button className="btn ghost" onClick={tryEngine} disabled={disabled || test.isPending}>
          {test.isPending ? "Test…" : "Tester"}
        </button>

        {settings.backend !== "env" && (
          <button
            className="btn ghost"
            onClick={() => {
              onNotice(null);
              reset.mutate();
            }}
            disabled={disabled}
          >
            {reset.isPending ? "Réinitialisation…" : "Revenir à l'instance"}
          </button>
        )}

        {!isAdmin && (
          <span style={{ fontSize: 11, color: "var(--faint)" }}>
            Seul un admin peut modifier ce réglage.
          </span>
        )}
      </div>
    </div>
  );
}
