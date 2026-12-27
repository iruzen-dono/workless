import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ResetPasswordPage from "./page";

const resetPassword = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    authApi: { ...actual.authApi, resetPassword: (...args: unknown[]) => resetPassword(...args) },
  };
});

let search = "token=tok-1&email=iruzen%40workless.test";
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  resetPassword.mockReset();
  search = "token=tok-1&email=iruzen%40workless.test";
});

describe("ResetPasswordPage", () => {
  it("envoie le token, l'email et le nouveau mot de passe", async () => {
    resetPassword.mockResolvedValueOnce({ message: "Mot de passe réinitialisé." });
    render(<ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText("nouveau mot de passe"), { target: { value: "NouveauPass123!" } });
    fireEvent.change(screen.getByLabelText("confirmation"), { target: { value: "NouveauPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Changer le mot de passe" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("réinitialisé"));
    expect(resetPassword).toHaveBeenCalledWith({
      token: "tok-1",
      email: "iruzen@workless.test",
      password: "NouveauPass123!",
      password_confirmation: "NouveauPass123!",
    });
  });

  it("sans token ni email, dit que le lien est incomplet", () => {
    search = "";
    render(<ResetPasswordPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("Lien incomplet");
  });

  it("affiche l'erreur quand le lien est expiré (422)", async () => {
    const { ApiError } = await import("@/lib/api");
    resetPassword.mockRejectedValueOnce(new ApiError("invalide", 422));
    render(<ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText("nouveau mot de passe"), { target: { value: "NouveauPass123!" } });
    fireEvent.change(screen.getByLabelText("confirmation"), { target: { value: "NouveauPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Changer le mot de passe" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("invalide ou expiré"));
  });
});
