import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LogTabs } from "./log-tabs";

describe("LogTabs", () => {
  it("opens on Reprendre with the retry log", () => {
    render(<LogTabs />);

    expect(screen.getByRole("tab", { name: "Reprendre" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(screen.getByRole("tabpanel").textContent).toContain("workless:run 1284 --wait");
  });

  it("swaps to the Rejouer log when its tab is chosen", async () => {
    render(<LogTabs />);

    fireEvent.click(screen.getByRole("tab", { name: "Rejouer" }));

    expect(await screen.findByText(/workless:replay 1284/)).toBeTruthy();
    expect(screen.getByRole("tabpanel").textContent).not.toContain("--wait");
    expect(screen.getByRole("tab", { name: "Rejouer" }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });

  it("moves between tabs with the arrow keys", async () => {
    render(<LogTabs />);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Reprendre" }), { key: "ArrowRight" });

    expect(await screen.findByText(/workless:replay 1284/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Rejouer" }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });
});
