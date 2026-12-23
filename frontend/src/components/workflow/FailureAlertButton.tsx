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
 * Where a failed run announces itself, and how loud it gets.
 *
 * Two events on one channel: every failed run, and — when a threshold is set —
 * one `workflow.failure_threshold` when the workflow crosses it. The second is
 * what turns forty identical alerts into a sentence; forty messages are a bug
 * to debug, the rate is the signal.
 *
 * A popover instead of a settings page: one URL, one shape, two numbers. The
 * workflow stays the owner of its revision: the save hands the fresh `rev` back
 * to the page, so the next graph save does not answer 409.
 */
export function FailureAlertButton({
  workflowId,
  url,
  format,
  thresholdCount,
  thresholdMinutes,
  onSaved,
}: {
  workflowId: number;
  url: string | null | undefined;
  format: Format | undefined;
  thresholdCount: number | null | undefined;
  thresholdMinutes: number | null | undefined;
  onSaved: (workflow: Workflow) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(url ?? "");
  const [draftFormat, setDraftFormat] = useState<Format>(format ?? "generic");
  const [draftCount, setDraftCount] = useState(thresholdCount ? String(thresholdCount) : "");
  const [draftMinutes, setDraftMinutes] = useState(
    thresholdMinutes ? String(thresholdMinutes) : "",
  );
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
  const thresholdArmed = Boolean(thresholdCount);

  async function save() {
    const trimmed = draftUrl.trim();

    if (trimmed !== "" && !/^https?:\/\//i.test(trimmed)) {
      toast.error("Une URL d'alerte commence par http:// ou https://");

      return;
    }

    // The threshold rides on the same channel: without a URL there is nowhere
    // for `workflow.failure_threshold` to land, so it is cleared with it.
    const clearChannel = trimmed === "";
    const count = clearChannel || draftCount === "" ? null : Number(draftCount);
    // No count, no window: a window typed without a count is not a rule, and
    // the server now refuses it (`required_with`) — it used to be stored inert.
    const minutes = clearChannel || count === null ? null : draftMinutes === "" ? 60 : Number(draftMinutes);

    if (count !== null && (!Number.isInteger(count) || count < 2 || count > 100)) {
      toast.error("Le seuil demande un nombre entier entre 2 et 100 échecs");

      return;
    }

    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) {
      toast.error("La fenêtre va de 1 à 1440 minutes");

      return;
    }

    setSaving(true);

    try {
      const result = await workflowsApi.update(workflowId, {
        failure_webhook_url: clearChannel ? null : trimmed,
        failure_webhook_format: draftFormat,
        failure_threshold_count: count,
        failure_threshold_minutes: minutes,
      });

      onSaved(result.data);
      toast.success(
        clearChannel
          ? "Alerte retirée : les échecs resteront dans l'historique."
          : count === null
            ? "Une alerte partira la prochaine fois qu'un run échoue."
            : `Une alerte par échec, plus un récapitulatif si ${count} échecs tombent en ${minutes} min.`,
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
            setDraftCount(thresholdCount ? String(thresholdCount) : "");
            setDraftMinutes(thresholdMinutes ? String(thresholdMinutes) : "");
          }
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          armed
            ? thresholdArmed
              ? "Alerte d'échec et seuil configurés"
              : "Alerte d'échec configurée"
            : "Prévenir quelqu'un quand un run échoue"
        }
        className={`inline-flex items-center gap-1 border px-2 py-0.5 text-xs transition-colors ${
          armed
            ? "border-ochre/60 text-ochre hover:bg-ochre/10"
            : "border-rule-strong text-muted hover:bg-raised hover:text-paper"
        }`}
      >
        {armed ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
        Alertes
        {thresholdArmed && (
          <span className="font-mono text-[10px] text-ochre">
            {thresholdCount}/{thresholdMinutes ?? 60}m
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Alerte d'échec"
          className="absolute right-0 top-full z-50 mt-1 w-80 rounded-lg border border-rule-strong bg-surface p-3 text-xs shadow-none"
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

          <p className="mt-3 block text-xs text-faint">Seuil (optionnel)</p>
          <div className="mt-1 flex items-center gap-1.5">
            <input
              aria-label="Nombre d'échecs dans la fenêtre"
              inputMode="numeric"
              value={draftCount}
              onChange={(event) => setDraftCount(event.target.value.replace(/[^\d]/g, ""))}
              placeholder="—"
              disabled={draftUrl.trim() === ""}
              className="w-12 border border-rule-strong bg-ink px-1.5 py-1 text-center font-mono text-xs text-paper placeholder:text-faint focus:border-signal focus:outline-none disabled:opacity-40"
            />
            <span className="text-xs text-faint">échecs en</span>
            <input
              aria-label="Fenêtre en minutes"
              inputMode="numeric"
              value={draftMinutes}
              onChange={(event) => setDraftMinutes(event.target.value.replace(/[^\d]/g, ""))}
              placeholder="60"
              disabled={draftUrl.trim() === ""}
              className="w-14 border border-rule-strong bg-ink px-1.5 py-1 text-center font-mono text-xs text-paper placeholder:text-faint focus:border-signal focus:outline-none disabled:opacity-40"
            />
            <span className="text-xs text-faint">min</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-faint">
            {draftUrl.trim() === ""
              ? "Arme d'abord une URL : le récapitulatif part sur le même canal."
              : "Un second événement workflow.failure_threshold, au plus une fois par fenêtre — le taux, pas quarante messages."}
          </p>

          <div className="mt-3 flex items-center justify-between gap-2">
            {armed ? (
              <button
                type="button"
                onClick={() => {
                  setDraftUrl("");
                  setDraftCount("");
                  setDraftMinutes("");
                }}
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
