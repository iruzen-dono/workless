"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";
import { setToken } from "@/lib/auth";

/**
 * The login page is the title page of the document: the claim set in a serif on
 * the left, the form as a ruled block on the right. No card floating in the dark.
 */
function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Only a local path: an absolute URL would turn the login into an open redirect.
  const next = searchParams.get("next");
  const destination = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await authApi.login(email, password);
      setToken(response.data.token);
      router.replace(destination);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "Email ou mot de passe incorrect."
          : "Connexion impossible. Vérifiez que l'API répond."
      );
      setPending(false);
    }
  };

  const claims: [string, string, string][] = [
    ["01", "version épinglée", "le graphe exact, pas « le workflow actuel »"],
    ["02", "première divergence", "l'étape où le run a cessé d'être celui prévu"],
    ["03", "replay", "rejouer une exécution sans la réécrire"],
  ];

  return (
    <div className="grid min-h-screen bg-ground text-paper md:grid-cols-[1.05fr_440px]">
      <div className="hidden flex-col justify-between border-r border-rule px-14 py-12 md:flex">
        <p className="eyebrow">auto-hébergé · votre infrastructure</p>

        <div className="max-w-[30rem]">
          <h1 className="font-display text-[44px] leading-[1.08] tracking-tight">
            Le moteur qui sait
            <br />
            ce qu&apos;il a exécuté.
          </h1>
          <p className="mt-5 max-w-[26rem] text-[15px] leading-relaxed text-muted">
            Chaque exécution garde la version du workflow qui l&apos;a produite,
            le premier endroit où elle a divergé, et de quoi la rejouer.
          </p>

          <ol className="mt-10 border-t border-rule">
            {claims.map(([n, title, note]) => (
              <li key={n} className="flex gap-4 border-b border-rule py-3.5">
                <span className="font-mono text-[10px] text-faint tabular-nums">{n}</span>
                <div>
                  <p className="text-[13px] text-paper">{title}</p>
                  <p className="mt-0.5 text-[12px] text-faint">{note}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
          Workless · moteur de workflows
        </p>
      </div>

      <div className="flex items-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-[340px]">
          <p className="eyebrow">connexion</p>
          <h2 className="mt-3 font-display text-[26px] leading-tight">
            Ouvrir la session
          </h2>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label className="eyebrow mb-2 block" htmlFor="email">
                email
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="vous@exemple.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div>
              <label className="eyebrow mb-2 block" htmlFor="password">
                mot de passe
              </label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="********"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>

            <p className="-mt-2 text-right">
              <Link
                href="/forgot-password"
                className="text-[12px] text-muted underline-offset-4 hover:text-paper hover:underline"
              >
                Mot de passe oublié ?
              </Link>
            </p>

            {error && (
              <p
                role="alert"
                className="border-l-2 border-brick bg-brick/10 px-3 py-2 text-[13px] text-paper"
              >
                {error}
              </p>
            )}

            <Button type="submit" size="lg" disabled={pending} className="w-full">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Se connecter"}
            </Button>
          </form>

          <p className="mt-6 border-t border-rule pt-4 text-[13px] text-muted">
            Pas encore de compte ?{" "}
            <Link href="/register" className="text-signal-text hover:underline">
              S&apos;inscrire
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
