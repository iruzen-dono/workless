import Link from "next/link";

/**
 * La 404 du site : le même papier que le reste (ground, hairline, serif), et
 * elle dit la seule chose utile — la page n'existe pas, en voici deux qui
 * existent. Next sert ce fichier pour toute URL inconnue ; avant, c'était sa
 * page blanche en anglais.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-ground px-6">
      <div className="max-w-lg border-t border-rule pt-6">
        <p className="eyebrow">404 — rien ici</p>
        <h1 className="mt-3 font-display text-[clamp(30px,5vw,44px)] leading-[1.05]">
          Cette page n&apos;existe pas.
        </h1>
        <p className="mt-4 max-w-[46ch] text-[13px] leading-relaxed text-muted">
          L&apos;adresse demandée n&apos;appartient à aucune page de cette instance. Rien
          n&apos;a été perdu : ni workflow, ni exécution.
        </p>
        <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-[11px]">
          <Link href="/" className="text-paper underline-offset-4 hover:underline">
            retour à l&apos;accueil →
          </Link>
          <Link
            href="/dashboard"
            className="text-muted underline-offset-4 hover:text-paper hover:underline"
          >
            tableau de bord →
          </Link>
        </div>
      </div>
    </main>
  );
}
