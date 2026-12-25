import Link from "next/link";
import { ExternalLink, Terminal } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { DrawIn, Reveal, Rise } from "@/components/motion/motion";

/**
 * The landing opens the way every other page does: a masthead, a figure you can
 * check, then the argument. The strip is not an illustration — its nine blocks
 * are drawn with the measured durations of one run, so the call that broke owns
 * 90% of the line before you read a single label.
 *
 * Everything on this page is true of the release it names: 22 step types, 79 API
 * routes, 635 tests (v1.2.1), MIT, self-hosted. Re-measure with the counts in
 * WORKLESS.md §7 when they move.
 */

const RUN_STEPS = [
  { n: "01", label: "Planification", ms: "2 ms", weight: 2, state: "ok" },
  { n: "02", label: "Lecture du registre", ms: "84 ms", weight: 84, state: "ok" },
  { n: "03", label: "Transformation", ms: "11 ms", weight: 11, state: "ok" },
  { n: "04", label: "Remboursements ?", ms: "1 ms", weight: 1, state: "ok" },
  { n: "05", label: "Construction du rapport", ms: "36 ms", weight: 36, state: "ok" },
  { n: "06", label: "Envoi à la finance", ms: "1 286 ms", weight: 1286, state: "failed" },
  { n: "07", label: "Notification", ms: "—", weight: 1, state: "never" },
  { n: "08", label: "Archivage", ms: "—", weight: 1, state: "never" },
  { n: "09", label: "Clôture", ms: "—", weight: 1, state: "never" },
];

const SEGMENT: Record<string, string> = {
  ok: "bg-ok",
  failed: "bg-brick",
  never: "border border-rule-strong",
};

const RETRY_LOG: [string, string][] = [
  ["# reprend à l'étape 06, avec la même entrée", "text-faint"],
  ["$ php artisan workless:run 1284 --wait", ""],
  ["  01–05  déjà terminées", "text-faint"],
  ["  06     envoi à la finance … 200", ""],
  ["  07–09  terminées", "text-faint"],
  ["", ""],
  ["  completed en 2 907 ms · exit 0", "text-ok"],
];

const REPLAY_LOG: [string, string][] = [
  ["# la définition telle quelle, plus tard", "text-faint"],
  ["$ php artisan workless:replay 1284", ""],
  ["  épinglée    v7 · 2026-11-28", ""],
  ["  run         nº 1391 démarré", ""],
  ["  identique   9 étapes, mêmes entrées", ""],
  ["", ""],
  ["  divergences : 0", "text-ok"],
];

const FACTS = [
  {
    title: "Épinglée, pas « actuelle »",
    body:
      "Un run exécute la définition avec laquelle il a démarré. Modifier un workflow ne réécrit jamais ce qui a déjà tourné : la version fait partie du dossier.",
  },
  {
    title: "La première divergence",
    body:
      "Comparez deux runs : la première étape qui diffère est la réponse. Pas un diff de deux fichiers de logs.",
  },
  {
    title: "Un audit qu'on peut envoyer",
    body:
      "Un fichier HTML autonome par exécution, inversé pour l'impression, un lien révocable, aucun compte requis pour l'ouvrir.",
  },
];

const FIGURES: [string, string][] = [
  ["types d'étapes", "22"],
  ["routes d'API", "79"],
  ["tests", "635"],
  ["licence", "MIT"],
];

function Log({ lines }: { lines: [string, string][] }) {
  return (
    <pre className="overflow-x-auto border border-rule bg-surface p-4 font-mono text-[11.5px] leading-[1.7]">
      {lines.map(([line, className], index) => (
        <div key={index} className={className || undefined}>
          {line || "\u00A0"}
        </div>
      ))}
    </pre>
  );
}

export default function HomePage() {
  const total = RUN_STEPS.reduce((sum, step) => sum + step.weight, 0);

  return (
    <div className="min-h-screen bg-ground text-paper">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 max-w-[1180px] items-center gap-6 px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="grid h-6 w-6 place-items-center border border-rule-strong">
              <span className="h-2.5 w-2.5 bg-signal" />
            </span>
            <span className="font-display text-[17px] leading-none">Workless</span>
          </Link>
          <p className="eyebrow hidden sm:block">moteur de workflows</p>
          <nav className="ml-auto hidden items-center gap-5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted md:flex">
            <a href="#trace" className="hover:text-paper">La trace</a>
            <a href="#reprendre" className="hover:text-paper">Reprendre</a>
            <a href="#installer" className="hover:text-paper">Installer</a>
          </nav>
          <Link
            href="/login"
            className="ml-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted hover:text-paper"
          >
            Connexion
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-[1180px] px-6 pb-14 pt-14 md:pb-20 md:pt-20">
          <Reveal>
            <p className="eyebrow">open source · MIT · auto-hébergé</p>
          </Reveal>
          <div className="mt-6 grid min-w-0 items-start gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)] lg:gap-16">
            <Reveal delay={0.06}>
              <h1 className="max-w-[18ch] font-display text-[clamp(38px,5.2vw,62px)] leading-[1.02] tracking-tight">
                <Rise className="block">Chaque exécution</Rise>
                <Rise className="block" delay={0.1}>
                  laisse une <span className="text-signal-text">trace</span>.
                </Rise>
              </h1>
              <p className="mt-6 max-w-[46ch] text-[15px] leading-relaxed text-muted">
                Quelle étape a échoué, avec quelle entrée, à quelle tentative, sur quelle
                définition épinglée. Puis on reprend à cette étape — ou on rejoue la version
                exacte, des mois plus tard.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href="/register" className={buttonVariants({ size: "lg" })}>
                  Démarrer
                </Link>
                <a href="#trace" className={buttonVariants({ variant: "outline", size: "lg" })}>
                  Voir un run
                </a>
                <a
                  href="https://github.com/iruzen-dono/workless"
                  className="ml-1 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted hover:text-paper"
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden />
                  GitHub
                </a>
              </div>
            </Reveal>

            <figure className="min-w-0 border border-rule bg-surface">
              <div className="flex items-baseline justify-between gap-4 border-b border-rule px-5 py-3">
                <p className="eyebrow">exécution nº 1284</p>
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-brick">
                  échouée · 502
                </p>
              </div>
              <div className="px-5 py-4">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="font-mono text-[12px]">nightly-export</p>
                  <p className="font-mono text-[11px] text-muted">épinglée v7</p>
                </div>

                <div className="mt-4 flex h-8 gap-[3px]" aria-hidden>
                  {RUN_STEPS.map((step, index) => (
                    <DrawIn
                      key={step.n}
                      delay={index * 0.045}
                      duration={step.state === "failed" ? 0.85 : 0.4}
                      style={{ flexBasis: 0, flexGrow: step.weight / total }}
                      className={`min-w-[3px] ${SEGMENT[step.state]}`}
                    />
                  ))}
                </div>
                <div className="mt-2 flex justify-between font-mono text-[10px] text-faint">
                  <span>0</span>
                  <span>1 420 ms</span>
                </div>

                <table className="mt-4 w-full border-collapse text-[12px]">
                  <caption className="sr-only">Étapes de l&apos;exécution 1284</caption>
                  <tbody>
                    {RUN_STEPS.slice(4).map((step) => (
                      <tr key={step.n} className="border-t border-rule">
                        <td className="w-8 py-1.5 font-mono text-[10px] text-faint">{step.n}</td>
                        <td
                          className={
                            "py-1.5 " +
                            (step.state === "failed"
                              ? "text-brick"
                              : step.state === "never"
                                ? "text-faint"
                                : "")
                          }
                        >
                          {step.label}
                        </td>
                        <td
                          className={
                            "py-1.5 text-right font-mono text-[11px] " +
                            (step.state === "failed" ? "text-brick" : "text-muted")
                          }
                        >
                          {step.ms}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 border-t border-rule pt-3 text-[12px] leading-relaxed text-muted">
                  L&apos;appel qui a échoué occupe{" "}
                  <span className="font-mono text-paper">90 %</span> de la bande. Les étapes 07 à
                  09 n&apos;ont jamais été démarrées — ni sautées, ni échouées.
                </p>
              </div>
            </figure>
          </div>
        </section>

        <section id="trace" className="border-y border-rule">
          <div className="mx-auto max-w-[1180px] px-6 py-12 md:py-16">
            <p className="eyebrow">01 — la trace</p>
            <h2 className="mt-3 max-w-[30ch] font-display text-[clamp(24px,3vw,34px)] leading-[1.12]">
              Une liste d&apos;étapes dit ce qui a tourné. La bande dit où le run a cessé
              d&apos;être le run attendu.
            </h2>
            <div className="mt-10 grid gap-x-10 gap-y-8 border-t border-rule pt-8 md:grid-cols-3">
              {FACTS.map((fact) => (
                <div
                  key={fact.title}
                  className="md:border-l md:border-rule md:pl-8 md:first:border-l-0 md:first:pl-0"
                >
                  <h3 className="text-[13px] font-medium tracking-tight text-paper">
                    {fact.title}
                  </h3>
                  <p className="mt-2 max-w-[34ch] text-[13px] leading-relaxed text-muted">
                    {fact.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="reprendre" className="border-b border-rule">
          <div className="mx-auto max-w-[1180px] px-6 py-12 md:py-16">
            <p className="eyebrow">02 — reprendre, rejouer</p>
            <div className="mt-3 grid min-w-0 gap-10 lg:grid-cols-2 lg:gap-16">
              <div>
                <h2 className="max-w-[26ch] font-display text-[clamp(24px,3vw,32px)] leading-[1.12]">
                  Reprendre à l&apos;étape qui a échoué, pas relancer depuis le début.
                </h2>
                <p className="mt-4 max-w-[44ch] text-[14px] leading-relaxed text-muted">
                  Les étapes précédentes ne sont pas rejouées : elles ne sont pas la partie cassée,
                  et leurs effets de bord n&apos;étaient pas idempotents.
                </p>
                <p className="mt-4 max-w-[44ch] text-[14px] leading-relaxed text-muted">
                  Rejouer, c&apos;est autre chose : la définition épinglée est réexécutée telle
                  quelle, des mois plus tard, pour répondre à « est-ce que ça se reproduirait ? ».
                </p>
              </div>
              <div className="min-w-0 space-y-4">
                <Log lines={RETRY_LOG} />
                <Log lines={REPLAY_LOG} />
              </div>
            </div>
          </div>
        </section>

        <section id="installer">
          <div className="mx-auto max-w-[1180px] px-6 py-12 md:py-16">
            <p className="eyebrow">03 — installer</p>
            <h2 className="mt-3 max-w-[24ch] font-display text-[clamp(24px,3vw,34px)] leading-[1.12]">
              Votre machine, vos données, aucune licence par siège.
            </h2>
            <div className="mt-8 grid min-w-0 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <div className="min-w-0 overflow-hidden border border-rule bg-surface p-4">
                <div className="flex items-center gap-2 border-b border-rule pb-3">
                  <Terminal className="h-3.5 w-3.5 text-muted" aria-hidden />
                  <p className="eyebrow">quatre minutes, depuis un clone</p>
                </div>
                <pre className="mt-3 overflow-x-auto font-mono text-[11.5px] leading-[1.8]">
                  {"$ git clone https://github.com/iruzen-dono/workless\n" +
                    "$ cd workless && docker compose up -d\n" +
                    "  → builder :3000 · api :8000 · queue et scheduler"}
                </pre>
              </div>
              <dl className="grid min-w-0 grid-cols-2 border-t border-rule sm:border-l sm:border-t-0">
                {FIGURES.map(([label, value], index) => (
                  <div
                    key={label}
                    className={
                      "border-rule px-5 py-4 " +
                      (index % 2 === 0 ? "border-r " : "") +
                      (index < 2 ? "border-b" : "")
                    }
                  >
                    <dt className="eyebrow">{label}</dt>
                    <dd className="numeral mt-1.5 text-[22px] leading-none">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto flex max-w-[1180px] flex-wrap items-end justify-between gap-8 px-6 py-14 md:py-20">
            <div>
              <p className="eyebrow">
                v0.4.1 — le moteur qui dit aussi ce qu&apos;il ne réparera pas
              </p>
              <h2 className="mt-3 max-w-[26ch] font-display text-[clamp(28px,3.6vw,44px)] leading-[1.05]">
                Arrêtez de deviner quel run a cassé. Demandez au moteur.
              </h2>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/register" className={buttonVariants({ size: "lg" })}>
                Démarrer
              </Link>
              <a
                href="https://github.com/iruzen-dono/workless"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Lire le code
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-6 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
          <span>Workless · MIT · 2026</span>
          <a className="hover:text-paper" href="https://github.com/iruzen-dono/workless">
            GitHub
          </a>
          <a
            className="hover:text-paper"
            href="https://github.com/iruzen-dono/workless/blob/main/docs/steps.md"
          >
            Types d&apos;étapes
          </a>
          <a
            className="hover:text-paper"
            href="https://github.com/iruzen-dono/workless/blob/main/docs/api.md"
          >
            API
          </a>
          <span className="ml-auto">auto-hébergé · sans télémétrie</span>
        </div>
      </footer>
    </div>
  );
}
