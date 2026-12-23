"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { ChevronDown } from "lucide-react";

/**
 * A cron expression, written the way somebody thinks about a schedule:
 * "every day at 07:00", not "0 7 * * *".
 *
 * The builder used to show the raw five-field string in a JSON box, with no
 * word on what it controlled or which timezone it was read in. This renders a
 * frequency, the values that go with it, a plain sentence, and the expression
 * the server will actually parse — and keeps a custom mode for what the presets
 * do not cover.
 */

const WEEKDAYS = [
  { value: "1", label: "lundi" },
  { value: "2", label: "mardi" },
  { value: "3", label: "mercredi" },
  { value: "4", label: "jeudi" },
  { value: "5", label: "vendredi" },
  { value: "6", label: "samedi" },
  { value: "0", label: "dimanche" },
];

type Mode = "minutes" | "hours" | "daily" | "weekly" | "monthly" | "custom";

type Draft = {
  mode: Mode;
  /** minutes: 1-59, hours: 1-23 */
  every: string;
  /** "HH:MM" for the time-of-day modes */
  time: string;
  /** day of week "0"-"6", or day of month "1"-"31" */
  day: string;
  /** the raw expression, in custom mode */
  raw: string;
};

const DEFAULT_DRAFT: Draft = { mode: "daily", every: "15", time: "07:00", day: "1", raw: "0 7 * * *" };

function splitTime(time: string): { hour: string; minute: string } {
  const [hour = "7", minute = "0"] = time.split(":");
  return { hour: String(Number(hour)), minute: String(Number(minute)) };
}

function toTime(hour: string, minute: string): string {
  return `${String(Number(hour)).padStart(2, "0")}:${String(Number(minute)).padStart(2, "0")}`;
}

/** Reads an expression back into the fields the form shows. */
export function describeCron(cron: string): Draft {
  const value = cron.trim();
  const fields = value.split(/\s+/);

  const as = (draft: Partial<Draft>): Draft => ({ ...DEFAULT_DRAFT, raw: value || DEFAULT_DRAFT.raw, ...draft });

  if (fields.length !== 5) {
    return as({ mode: "custom" });
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;

  if (minute === "*" && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return as({ mode: "minutes", every: "1" });
  }

  const everyMinutes = minute.match(/^\*\/(\d+)$/);
  if (everyMinutes && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return as({ mode: "minutes", every: everyMinutes[1] });
  }

  const everyHours = hour.match(/^\*\/(\d+)$/);
  if (/^\d+$/.test(minute) && everyHours && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return as({ mode: "hours", every: everyHours[1], time: toTime("0", minute) });
  }

  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && month === "*") {
    const time = toTime(hour, minute);

    if (dayOfMonth === "*" && dayOfWeek === "*") {
      return as({ mode: "daily", time });
    }

    if (dayOfMonth === "*" && /^[0-6]$/.test(dayOfWeek)) {
      return as({ mode: "weekly", time, day: dayOfWeek });
    }

    if (/^\d+$/.test(dayOfMonth) && dayOfWeek === "*") {
      return as({ mode: "monthly", time, day: dayOfMonth });
    }
  }

  return as({ mode: "custom" });
}

/** Builds the expression the scheduler will read. */
export function buildCron(draft: Draft): string {
  const { hour, minute } = splitTime(draft.time);

  switch (draft.mode) {
    case "minutes": {
      const every = Math.min(59, Math.max(1, Number(draft.every) || 1));
      return every === 1 ? "* * * * *" : `*/${every} * * * *`;
    }
    case "hours": {
      const every = Math.min(23, Math.max(1, Number(draft.every) || 1));
      return `${minute} */${every} * * *`;
    }
    case "weekly":
      return `${minute} ${hour} * * ${draft.day}`;
    case "monthly":
      return `${minute} ${hour} ${Math.min(31, Math.max(1, Number(draft.day) || 1))} * *`;
    case "custom":
      return draft.raw.trim();
    case "daily":
    default:
      return `${minute} ${hour} * * *`;
  }
}

/** The sentence under the form: when the workflow will actually start. */
export function describeSentence(draft: Draft): string {
  const { hour, minute } = splitTime(draft.time);
  const at = `${hour.padStart(2, "0")}h${minute.padStart(2, "0")}`;
  const weekday = WEEKDAYS.find((day) => day.value === draft.day)?.label ?? "lundi";

  switch (draft.mode) {
    case "minutes": {
      const every = Math.min(59, Math.max(1, Number(draft.every) || 1));
      return every === 1 ? "Le workflow démarre chaque minute." : `Le workflow démarre toutes les ${every} minutes.`;
    }
    case "hours": {
      const every = Math.min(23, Math.max(1, Number(draft.every) || 1));
      return `Le workflow démarre toutes les ${every} heures, à la minute ${minute}.`;
    }
    case "weekly":
      return `Le workflow démarre chaque ${weekday} à ${at}.`;
    case "monthly":
      return `Le workflow démarre le ${draft.day} de chaque mois à ${at}.`;
    case "custom":
      return "Expression personnalisée : elle est lue telle quelle par le planificateur.";
    case "daily":
    default:
      return `Le workflow démarre chaque jour à ${at}.`;
  }
}

type Props = {
  value: string;
  onChange: (cron: string) => void;
};

export default function CronField({ value, onChange }: Props) {
  const parsed = useMemo(() => describeCron(value), [value]);
  const [draft, setDraft] = useState<Draft>(() => parsed);

  // The value can change behind the form (a preset, undo, another node): follow
  // it, unless it is the expression this draft just produced. Adjusting state
  // during render is React's documented pattern for derived props.
  if (buildCron(draft) !== value.trim()) {
    setDraft(describeCron(value));
  }

  const apply = (next: Partial<Draft>) => {
    const merged = { ...draft, ...next };
    setDraft(merged);
    onChange(buildCron(merged));
  };

  const cron = buildCron(draft);

  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-snug text-faint">
        Ce nœud ne fait rien par lui-même : il dit <strong>quand</strong> Workless lance le workflow.
        L&apos;heure est lue dans le fuseau de la planification (UTC par défaut).
      </p>

      <div className="relative">
        <select
          aria-label="Fréquence"
          className="w-full h-9 rounded-md border border-rule-strong bg-raised px-3 py-1 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
          value={draft.mode}
          onChange={(e) => apply({ mode: e.target.value as Mode })}
        >
          <option value="minutes">Toutes les N minutes</option>
          <option value="hours">Toutes les N heures</option>
          <option value="daily">Chaque jour</option>
          <option value="weekly">Chaque semaine</option>
          <option value="monthly">Chaque mois</option>
          <option value="custom">Personnalisé (expression cron)</option>
        </select>
        <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-faint pointer-events-none" />
      </div>

      {(draft.mode === "minutes" || draft.mode === "hours") && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">Toutes les</span>
          <Input
            aria-label="Intervalle"
            type="number"
            min={1}
            max={draft.mode === "minutes" ? 59 : 23}
            className="w-20 bg-raised border-rule-strong text-paper"
            value={draft.every}
            onChange={(e) => apply({ every: e.target.value })}
          />
          <span className="text-xs text-muted">{draft.mode === "minutes" ? "minutes" : "heures"}</span>
        </div>
      )}

      {draft.mode !== "minutes" && draft.mode !== "custom" && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">
            {draft.mode === "weekly" ? "Le" : draft.mode === "monthly" ? "Le jour" : "À"}
          </span>
          {draft.mode === "weekly" && (
            <div className="relative">
              <select
                aria-label="Jour de la semaine"
                className="h-9 rounded-md border border-rule-strong bg-raised px-3 text-sm text-paper appearance-none focus:outline-none focus:ring-1 focus:border-signal"
                value={draft.day}
                onChange={(e) => apply({ day: e.target.value })}
              >
                {WEEKDAYS.map((day) => (
                  <option key={day.value} value={day.value}>
                    {day.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-faint pointer-events-none" />
            </div>
          )}
          {draft.mode === "monthly" && (
            <Input
              aria-label="Jour du mois"
              type="number"
              min={1}
              max={31}
              className="w-20 bg-raised border-rule-strong text-paper"
              value={draft.day}
              onChange={(e) => apply({ day: e.target.value })}
            />
          )}
          <Input
            aria-label="Heure"
            type="time"
            className="w-32 bg-raised border-rule-strong text-paper"
            value={draft.time}
            onChange={(e) => apply({ time: e.target.value })}
          />
        </div>
      )}

      {draft.mode === "custom" && (
        <div className="space-y-1">
          <Input
            aria-label="Expression cron"
            className="bg-raised border-rule-strong text-paper font-mono"
            placeholder="0 7 * * *"
            value={draft.raw}
            onChange={(e) => apply({ raw: e.target.value })}
          />
          <p className="text-[11px] leading-snug text-faint">
            Cinq champs séparés par un espace : minute, heure, jour du mois, mois, jour de la semaine.
            <code className="mx-1">*</code> veut dire « à chaque fois », <code className="mx-1">*/5</code> « tous les 5 ».
          </p>
        </div>
      )}

      <p className="text-[11px] text-muted">{describeSentence(draft)}</p>

      <p className="text-[11px] text-faint">
        Expression : <code className="text-paper">{cron || "(vide)"}</code>
      </p>
    </div>
  );
}
