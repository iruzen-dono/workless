"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { invitationsApi } from "@/lib/api";

/**
 * L'écran qu'ouvre le lien d'invitation : /invite/{token}. Le token est la
 * capacité ; la page dit qui est invité, où et pour quel rôle. « Rejoindre »
 * n'aboutit que si la session porte la même adresse — l'API le vérifie.
 */
export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const token = params.token as string;
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => invitationsApi.show(token),
    retry: false,
  });

  const invitation = data?.data;

  const accept = useMutation({
    mutationFn: () => invitationsApi.accept(token),
    onSuccess: () => router.replace("/dashboard"),
    onError: (err: Error) => setError(err.message),
  });

  const next = `/invite/${token}`;

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (isError || !invitation) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground px-6 text-paper">
        <div className="w-full max-w-[380px]">
          <p className="eyebrow">invitation</p>
          <h1 className="mt-3 font-display text-[26px] leading-tight">
            Ce lien n&apos;existe pas.
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Il a peut-être été révoqué. Demandez un nouveau lien à la personne qui vous a
            invité.
          </p>
        </div>
      </div>
    );
  }

  if (!invitation.valid) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground px-6 text-paper">
        <div className="w-full max-w-[380px]">
          <p className="eyebrow">invitation</p>
          <h1 className="mt-3 font-display text-[26px] leading-tight">
            Invitation {invitation.accepted ? "déjà utilisée" : "expirée"}.
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {invitation.accepted
              ? "Ce lien a déjà été accepté. Connectez-vous pour retrouver l'espace."
              : "Ce lien a expiré. Demandez-vous en un nouveau."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-ground px-6 text-paper">
      <div className="w-full max-w-[380px]">
        <p className="eyebrow">invitation</p>
        <h1 className="mt-3 font-display text-[26px] leading-tight">
          Rejoindre {invitation.workspace.name ?? "cet espace"}
        </h1>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          <span className="font-mono text-[12px] text-paper">{invitation.email}</span> est invité à
          rejoindre cet espace comme{" "}
          {invitation.role === "admin" ? "admin" : "membre"}.
        </p>

        {error && (
          <p role="alert" className="mt-4 border-l-2 border-brick bg-brick/10 px-3 py-2 text-[13px]">
            {error}
          </p>
        )}

        <Button
          type="button"
          className="mt-5 w-full"
          disabled={accept.isPending}
          onClick={() => accept.mutate()}
        >
          {accept.isPending ? "…" : "Rejoindre"}
        </Button>

        <p className="mt-4 text-[13px] leading-relaxed text-muted">
          Il faut être connecté avec cette adresse.{" "}
          <Link
            href={`/login?next=${encodeURIComponent(next)}`}
            className="text-paper underline underline-offset-2"
          >
            Se connecter
          </Link>{" "}
          ou{" "}
          <Link
            href={`/register?next=${encodeURIComponent(next)}`}
            className="text-paper underline underline-offset-2"
          >
            créer un compte
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
