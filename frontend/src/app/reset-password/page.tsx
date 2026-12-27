"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";

/**
 * La page que le lien du mail ouvre : /reset-password?token=…&email=…
 * Le token vient de la query string ; le formulaire envoie le nouveau mot de
 * passe et l'API révoque toutes les sessions ouvertes.
 */
function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const email = params.get("email") ?? "";

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!token || !email) {
    return (
      <p role="alert" className="border-l-2 border-brick bg-brick/10 px-3 py-2 text-[13px] text-paper">
        Lien incomplet : ouvrez celui du mail, ou refaites une demande.
      </p>
    );
  }

  if (done) {
    return (
      <div className="space-y-4">
        <p role="status" className="border-l-2 border-ok bg-ok/10 px-3 py-2 text-[13px] text-paper">
          Mot de passe réinitialisé. Toutes les sessions ouvertes ont été fermées.
        </p>
        <Link href="/login" className="text-[13px] text-signal-text hover:underline">
          Se connecter avec le nouveau mot de passe →
        </Link>
      </div>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      await authApi.resetPassword({
        token,
        email,
        password,
        password_confirmation: confirmation,
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 422
          ? "Ce lien est invalide ou expiré, ou le mot de passe est trop court (8 caractères)."
          : "Réinitialisation impossible. Vérifiez que l'API répond."
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mt-8 space-y-5">
      <div>
        <label className="eyebrow mb-2 block" htmlFor="password">
          nouveau mot de passe
        </label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          placeholder="********"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          minLength={8}
          required
        />
      </div>
      <div>
        <label className="eyebrow mb-2 block" htmlFor="password_confirmation">
          confirmation
        </label>
        <Input
          id="password_confirmation"
          type="password"
          autoComplete="new-password"
          placeholder="********"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          minLength={8}
          required
        />
      </div>

      {error && (
        <p role="alert" className="border-l-2 border-brick bg-brick/10 px-3 py-2 text-[13px] text-paper">
          {error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Changer le mot de passe"}
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ground px-6 py-12 text-paper">
      <div className="w-full max-w-[340px]">
        <p className="eyebrow">mot de passe</p>
        <h1 className="mt-3 font-display text-[26px] leading-tight">
          Choisir un nouveau mot de passe
        </h1>
        <Suspense fallback={<p className="mt-6 text-[13px] text-muted">Chargement…</p>}>
          <ResetForm />
        </Suspense>
        <p className="mt-6 border-t border-rule pt-4 text-[13px] text-muted">
          <Link href="/login" className="text-signal-text hover:underline">
            Retour à la connexion
          </Link>
        </p>
      </div>
    </div>
  );
}
