import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ForgotPasswordPage from "./page";

const forgotPassword = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    authApi: { ...actual.authApi, forgotPassword: (...args: unknown[]) => forgotPassword(...args) },
  };
});

describe("ForgotPasswordPage", () => {
  it("envoie la demande et montre la réponse de l'API", async () => {
    forgotPassword.mockResolvedValueOnce({
      message: "Si un compte existe pour cette adresse, un lien de réinitialisation vient d'être envoyé.",
    });
    render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText("email"), { target: { value: "iruzen@workless.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer le lien" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Si un compte existe"));
    expect(forgotPassword).toHaveBeenCalledWith("iruzen@workless.test");
  });

  it("dit quand l'API refuse la demande (422)", async () => {
    const { ApiError } = await import("@/lib/api");
    forgotPassword.mockRejectedValueOnce(new ApiError("Validation failed.", 422));
    render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText("email"), { target: { value: "iruzen@workless.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer le lien" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("pas valide"));
  });
});
