"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";

/**
 * Mot de passe oublié : la demande. La réponse de l'API est la même que
 * l'adresse existe ou non — la page ne dit pas autre chose.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    setMessage(null);

    try {
      const response = await authApi.forgotPassword(email);
      setMessage(response.message);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 422
          ? "Cette adresse e-mail n'est pas valide."
          : "Demande impossible. Vérifiez que l'API répond."
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-ground px-6 py-12 text-paper">
      <div className="w-full max-w-[340px]">
        <p className="eyebrow">mot de passe</p>
        <h1 className="mt-3 font-display text-[26px] leading-tight">
          Recevoir un lien de réinitialisation
        </h1>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Entrez l&apos;adresse du compte : un lien valable une heure y sera envoyé.
        </p>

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

          {message && (
            <p
              role="status"
              className="border-l-2 border-ok bg-ok/10 px-3 py-2 text-[13px] text-paper"
            >
              {message}
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="border-l-2 border-brick bg-brick/10 px-3 py-2 text-[13px] text-paper"
            >
              {error}
            </p>
          )}

          <Button type="submit" size="lg" disabled={pending} className="w-full">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Envoyer le lien"}
          </Button>
        </form>

        <p className="mt-6 border-t border-rule pt-4 text-[13px] text-muted">
          <Link href="/login" className="text-signal-text hover:underline">
            Retour à la connexion
          </Link>
        </p>
      </div>
    </div>
  );
}
