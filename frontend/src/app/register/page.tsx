"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { ApiError, authApi } from "@/lib/api";
import { setToken } from "@/lib/auth";

const fieldClass =
  "bg-ground border-rule text-paper placeholder:text-faint";

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next");
  const destination = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await authApi.register({
        name,
        email,
        password,
        workspace_name: workspace || undefined,
      });
      setToken(response.data.token);
      router.replace(destination);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setError("Mot de passe trop court (8 caractères minimum) ou email déjà utilisé.");
      } else {
        setError("Inscription impossible. Vérifiez que l'API répond.");
      }
      setPending(false);
    }
  };

  return (
    <div className="min-h-screen bg-ground flex items-center justify-center p-4">
      <Card className="w-full max-w-sm border-rule bg-surface p-6">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-signal">
              <Workflow className="h-5 w-5 text-paper" />
            </div>
          </div>
          <h1 className="text-xl font-bold text-paper">Inscription</h1>
          <p className="text-sm text-faint mt-1">Créez votre compte Workless</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-sm font-medium text-paper block mb-1.5" htmlFor="name">
              Nom
            </label>
            <Input
              id="name"
              autoComplete="name"
              placeholder="Votre nom"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={fieldClass}
              required
            />
          </div>
          <div>
            <label className="text-sm font-medium text-paper block mb-1.5" htmlFor="email">
              Email
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="vous@exemple.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={fieldClass}
              required
            />
          </div>
          <div>
            <label className="text-sm font-medium text-paper block mb-1.5" htmlFor="password">
              Mot de passe
            </label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="8 caractères minimum"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={fieldClass}
              minLength={8}
              required
            />
          </div>
          <div>
            <label className="text-sm font-medium text-paper block mb-1.5" htmlFor="workspace">
              Espace de travail <span className="text-faint">(optionnel)</span>
            </label>
            <Input
              id="workspace"
              placeholder="Mon équipe"
              value={workspace}
              onChange={(event) => setWorkspace(event.target.value)}
              className={fieldClass}
            />
          </div>

          {error && (
            <p role="alert" className="rounded-md border border-brick/40 bg-brick/10 px-3 py-2 text-sm text-brick">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={pending}
            className="w-full bg-signal hover:bg-signal text-paper"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer mon compte"}
          </Button>
        </form>

        <p className="text-center text-sm text-faint mt-6">
          Déjà un compte ?{" "}
          <Link href="/login" className="text-signal-text hover:text-signal-text">
            Se connecter
          </Link>
        </p>
      </Card>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
