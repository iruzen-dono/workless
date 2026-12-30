import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import InvitePage from "./page";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: "tok-1" }),
  useRouter: () => ({ replace: push }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/api", () => ({
  invitationsApi: {
    show: vi.fn(() =>
      Promise.resolve({
        data: {
          email: "charlie@example.test",
          role: "member",
          workspace: { name: "Acme" },
          expires_at: "2027-01-06T00:00:00Z",
          accepted: false,
          valid: true,
        },
      })
    ),
    accept: vi.fn(() =>
      Promise.resolve({ message: "Invitation accepted.", data: { id: 1, name: "Acme", slug: "acme" } })
    ),
  },
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <InvitePage />
    </QueryClientProvider>
  );
}

describe("InvitePage", () => {
  it("dit qui est invité, où, et garde le token dans les liens de connexion", async () => {
    renderPage();

    expect(await screen.findByText(/Rejoindre Acme/)).toBeInTheDocument();
    expect(screen.getByText("charlie@example.test")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Se connecter" })).toHaveAttribute(
      "href",
      "/login?next=%2Finvite%2Ftok-1"
    );
    expect(screen.getByRole("link", { name: "créer un compte" })).toHaveAttribute(
      "href",
      "/register?next=%2Finvite%2Ftok-1"
    );
  });

  it("Rejoindre accepte l'invitation puis renvoie au tableau de bord", async () => {
    renderPage();

    await screen.findByText(/Rejoindre Acme/);
    fireEvent.click(screen.getByRole("button", { name: "Rejoindre" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
  });
});
