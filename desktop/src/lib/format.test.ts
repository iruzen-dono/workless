import { describe, expect, it } from "vitest";
import { fmtDuration, isTerminal, statusInk, statusLabel, workflowStatusLabel } from "./format";

describe("format", () => {
  it("fmtDuration walks ms → s → min → h → j", () => {
    expect(fmtDuration(null)).toBe("—");
    expect(fmtDuration(450)).toBe("450 ms");
    expect(fmtDuration(1500)).toBe("1.5 s");
    expect(fmtDuration(90_000)).toBe("1 min 30 s");
    expect(fmtDuration(3_661_000)).toBe("1 h 1 min");
    expect(fmtDuration(407_233_092)).toBe("4 j 17 h");
  });

  it("statusInk maps every run state to an ink, unknown to idle", () => {
    expect(statusInk("completed")).toBe("ok");
    expect(statusInk("failed")).toBe("brick");
    expect(statusInk("completed_with_errors")).toBe("ochre");
    expect(statusInk("running")).toBe("signal");
    expect(statusInk("cancelled")).toBe("idle");
    expect(statusInk("something_new")).toBe("idle");
  });

  it("isTerminal is true only for the four final states", () => {
    for (const s of ["completed", "completed_with_errors", "failed", "cancelled"]) {
      expect(isTerminal(s)).toBe(true);
    }
    for (const s of ["pending", "running", "paused"]) {
      expect(isTerminal(s)).toBe(false);
    }
  });

  it("statusLabel speaks the French words the web uses", () => {
    expect(statusLabel("completed_with_errors")).toBe("terminé avec erreurs");
    expect(statusLabel("failed")).toBe("échec");
    expect(statusLabel("paused")).toBe("en pause");
    expect(statusLabel("skipped")).toBe("ignoré");
    expect(statusLabel("something_new")).toBe("something new");
  });

  it("workflowStatusLabel speaks the words of the Workflows page", () => {
    expect(workflowStatusLabel("draft")).toBe("brouillon");
    expect(workflowStatusLabel("active")).toBe("actif");
    expect(workflowStatusLabel("mystery")).toBe("mystery");
  });
});
