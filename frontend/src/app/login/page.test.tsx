import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "./page";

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
      login: vi.fn(() => Promise.resolve({ data: { token: "tok" } })),
    },
  };
});

function submit() {
  fireEvent.change(screen.getByLabelText("email"), { target: { value: "a@b.test" } });
  fireEvent.change(screen.getByLabelText("mot de passe"), { target: { value: "Password123!" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
}

describe("LoginPage — ?next=", () => {
  beforeEach(() => replace.mockClear());

  it("revient au chemin local du next après connexion", async () => {
    search.value = "next=/invite/abc";
    render(<LoginPage />);
    submit();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/invite/abc"));
  });

  it("ignore un next absolu — pas d'open redirect", async () => {
    search.value = "next=//evil.example/x";
    render(<LoginPage />);
    submit();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard"));
  });
});
