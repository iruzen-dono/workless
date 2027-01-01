import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RegisterPage from "./page";

const { replace, search } = vi.hoisted(() => ({
  replace: vi.fn(),
  search: { value: "" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search.value),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      register: vi.fn(() => Promise.resolve({ data: { token: "tok" } })),
    },
  };
});

function submit() {
  fireEvent.change(screen.getByLabelText("Nom"), { target: { value: "Charlie" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "charlie@workless.test" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "Password123!" } });
  fireEvent.click(screen.getByRole("button", { name: "Créer mon compte" }));
}

describe("RegisterPage — ?next=", () => {
  beforeEach(() => replace.mockClear());

  it("après l'inscription, revient au lien d'invitation (next local)", async () => {
    search.value = "next=/invite/tok-1";
    render(<RegisterPage />);
    submit();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/invite/tok-1"));
  });

  it("sans next, va au tableau de bord", async () => {
    search.value = "";
    render(<RegisterPage />);
    submit();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
  });
});
