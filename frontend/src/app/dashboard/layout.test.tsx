import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { clearToken } from "@/lib/auth";
import DashboardLayout from "./layout";

// The layout used to clearToken() + router.replace("/login") on ANY error from
// /auth/me — a 500, a 429 or a dropped connection signed the user out mid-work.
// Only the API client answers a 401 (clearToken + reload, lib/api.ts); the
// shell must leave the session alone and say the API did not answer instead.
const me = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      me: (...args: unknown[]) => me(...args),
      logout: vi.fn(() => Promise.resolve()),
    },
  };
});

vi.mock("@/lib/auth", () => ({
  clearToken: vi.fn(),
  authHeader: () => ({}),
}));

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/dashboard",
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

function renderLayout() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DashboardLayout>
        <div>contenu du tableau</div>
      </DashboardLayout>
    </QueryClientProvider>
  );
}

const USER = {
  data: {
    id: 1,
    name: "Iruzen",
    email: "iruzen@workless.test",
    role: "admin" as const,
    workspace: { id: 1, name: "Labo", slug: "labo" },
  },
};

beforeEach(() => {
  me.mockReset();
  vi.mocked(clearToken).mockClear();
  replace.mockClear();
});

describe("DashboardLayout — une erreur /auth/me non-401 ne déconnecte pas", () => {
  it("500 sur /auth/me : garde la session, montre « Réessayer »", async () => {
    me.mockRejectedValueOnce(new ApiError("Server Error", 500));
    renderLayout();

    const retry = await screen.findByRole("button", { name: "Réessayer" });
    expect(retry).toBeInTheDocument();
    expect(clearToken).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText("contenu du tableau")).not.toBeInTheDocument();
  });

  it("« Réessayer » relance /auth/me et rend le shell quand l'API revient", async () => {
    me.mockRejectedValueOnce(new ApiError("Server Error", 500));
    me.mockResolvedValueOnce(USER);
    renderLayout();

    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }));

    await waitFor(() => expect(screen.getByText("contenu du tableau")).toBeInTheDocument());
    expect(me).toHaveBeenCalledTimes(2);
    expect(clearToken).not.toHaveBeenCalled();
  });

  it("429 sur /auth/me : même traitement — pas de déconnexion", async () => {
    me.mockRejectedValueOnce(new ApiError("Too Many Attempts.", 429));
    renderLayout();

    await screen.findByRole("button", { name: "Réessayer" });
    expect(clearToken).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
