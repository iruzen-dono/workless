import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { CommandPalette } from "./CommandPalette";

function renderPalette(onClose = vi.fn()) {
  const router = createMemoryRouter(
    [
      { path: "/", element: <CommandPalette onClose={onClose} /> },
      { path: "/queue", element: <div>queue page</div> },
    ],
    { initialEntries: ["/"] }
  );
  render(<RouterProvider router={router} />);
  return { router, onClose };
}

describe("CommandPalette", () => {
  it("lists every destination before a query", () => {
    renderPalette();
    expect(screen.getByText("Cockpit")).toBeInTheDocument();
    expect(screen.getByText("Queue")).toBeInTheDocument();
  });

  it("filters on the query and Enter navigates there then closes", async () => {
    const { router, onClose } = renderPalette();

    const input = screen.getByPlaceholderText(/Aller à/);
    fireEvent.change(input, { target: { value: "queue" } });

    expect(screen.getByText("Queue")).toBeInTheDocument();
    expect(screen.queryByText("Cockpit")).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(router.state.location.pathname).toBe("/queue"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says so when nothing matches", () => {
    renderPalette();
    fireEvent.change(screen.getByPlaceholderText(/Aller à/), { target: { value: "zzz" } });
    expect(screen.getByText("Aucune destination.")).toBeInTheDocument();
  });
});
