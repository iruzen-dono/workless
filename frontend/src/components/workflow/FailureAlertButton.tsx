"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";
import { workflowsApi } from "@/lib/api";
import type { Workflow } from "@/types";

type Format = NonNullable<Workflow["failure_webhook_format"]>;

const FORMATS: { value: Format; label: string }[] = [
  { value: "generic", label: "JSON — n'importe quel endpoint" },
  { value: "slack", label: "Slack — { text }" },
  { value: "discord", label: "Discord — { content }" },
];

/**
 * Where a failed run announces itself.
 *
 * A popover instead of a settings page: one URL, one shape, and the button
 * itself says whether an alert is armed (filled bell + dot) or not. The
 * workflow stays the owner of its revision: the save hands the fresh `rev` back
 * to the page, so the next graph save does not answer 409.
 */
export function FailureAlertButton({
  workflowId,
  url,
  format,
  onSaved,
}: {
  workflowId: number;
  url: string | null | undefined;
  format: Format | undefined;
  onSaved: (workflow: Workflow) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(url ?? "");
  const [draftFormat, setDraftFormat] = useState<Format>(format ?? "generic");
  const [saving, setSaving] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function onPointer(event: MouseEvent) {
      if (panel.current && !panel.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const armed = Boolean(url);

  async function save() {
    const trimmed = draftUrl.trim();

    if (trimmed !== "" && !/^https?:\/\//i.test(trimmed)) {
      toast.error("Une URL d'alerte commence par http:// ou https://");

      return;
    }

    setSaving(true);

    try {
      const result = await workflowsApi.update(workflowId, {
        failure_webhook_url: trimmed === "" ? null : trimmed,
        failure_webhook_format: draftFormat,
      });

      onSaved(result.data);
      toast.success(
        trimmed === ""
          ? "Alerte retirée : les échecs resteront dans l'historique."
          : "Une alerte partira la prochaine fois qu'un run échoue.",
      );
      setOpen(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative" ref={panel}>
      <button
        type="button"
        onClick={() => {
          // Opening re-reads the props: the draft belongs to the popover, not
          // to an effect that fires on every render of the page.
          if (!open) {
            setDraftUrl(url ?? "");
            setDraftFormat(format ?? "generic");
          }
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={armed ? "Alerte d'échec configurée" : "Prévenir quelqu'un quand un run échoue"}
        className={`inline-flex items-center gap-1 border px-2 py-0.5 text-xs transition-colors ${
          armed
            ? "border-ochre/60 text-ochre hover:bg-ochre/10"
            : "border-rule-strong text-muted hover:bg-raised hover:text-paper"
        }`}
      >
        {armed ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
        Alertes
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Alerte d'échec"
          className="absolute right-0 top-full z-50 mt-1 w-80 border border-rule-strong bg-surface p-3 text-xs shadow-lg"
        >
          <p className="text-xs uppercase tracking-wide text-faint">Alerte d&apos;échec</p>
          <p className="mt-1 text-xs text-muted">
            Appelée une fois quand un run échoue — avec le run, la version, l&apos;étape et
            l&apos;erreur. Vide = silence.
          </p>

          <label className="mt-3 block text-xs text-faint" htmlFor="failure-webhook-url">
            URL
          </label>
          <input
            id="failure-webhook-url"
            value={draftUrl}
            onChange={(event) => setDraftUrl(event.target.value)}
            placeholder="https://hooks.slack.com/services/…"
            spellCheck={false}
            className="mt-1 w-full border border-rule-strong bg-ink px-2 py-1 font-mono text-xs text-paper placeholder:text-faint focus:border-signal focus:outline-none"
          />

          <label className="mt-2 block text-xs text-faint" htmlFor="failure-webhook-format">
            Format du corps
          </label>
          <select
            id="failure-webhook-format"
            value={draftFormat}
            onChange={(event) => setDraftFormat(event.target.value as Format)}
            className="mt-1 w-full border border-rule-strong bg-ink px-2 py-1 text-xs text-paper focus:border-signal focus:outline-none"
          >
            {FORMATS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <div className="mt-3 flex items-center justify-between gap-2">
            {armed ? (
              <button
                type="button"
                onClick={() => setDraftUrl("")}
                className="text-xs text-faint underline-offset-2 hover:text-brick hover:underline"
              >
                Retirer l&apos;alerte
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="border border-rule-strong px-2.5 py-1 text-xs text-muted hover:bg-raised"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="border border-signal px-2.5 py-1 text-xs text-signal-text hover:bg-signal/10 disabled:opacity-50"
              >
                {saving ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
