import { describe, expect, it } from "vitest";
import {
  APPROVAL_LABELS,
  APPROVAL_STATUSES,
  EXECUTION_FILTERS,
  EXECUTION_STATUSES,
  STATUS_LABELS,
  STATUS_STYLES,
} from "./status-styles";

/**
 * The bug this catches: a status the API can return with no badge class, so the
 * executions list renders it in the default grey next to a coloured one.
 */
describe("STATUS_STYLES", () => {
  it("has a style for every status the API can return", () => {
    for (const status of EXECUTION_STATUSES) {
      expect(STATUS_STYLES).toHaveProperty(status);
    }
  });

  it("covers the seven statuses the executions table allows", () => {
    // Kept literal on purpose: this is the contract with the database enum.
    expect([...EXECUTION_STATUSES].sort()).toEqual(
      ["cancelled", "completed", "completed_with_errors", "failed", "paused", "pending", "running"]
    );
  });

  it("gives every status a non-empty class list", () => {
    for (const status of EXECUTION_STATUSES) {
      expect(STATUS_STYLES[status]?.trim().length ?? 0).toBeGreaterThan(0);
    }
  });

  it("offers every status in the list filter, plus the empty one", () => {
    expect(EXECUTION_FILTERS).toEqual(["", ...EXECUTION_STATUSES]);
  });
});

describe("STATUS_LABELS", () => {
  it("has a French word for every status the API can return, skipped included", () => {
    for (const status of [...EXECUTION_STATUSES, "skipped"]) {
      expect(STATUS_LABELS[status]?.trim().length ?? 0).toBeGreaterThan(0);
    }
  });

  it("never prints the raw English enum", () => {
    for (const status of [...EXECUTION_STATUSES, "skipped"]) {
      expect(STATUS_LABELS[status]).not.toBe(status);
      expect(STATUS_LABELS[status]).not.toContain("_");
    }
  });
});

describe("APPROVAL_LABELS", () => {
  it("has a French word for every approval status the API can return", () => {
    for (const status of APPROVAL_STATUSES) {
      expect(APPROVAL_LABELS[status]?.trim().length ?? 0).toBeGreaterThan(0);
    }
  });

  it("never prints the raw English enum", () => {
    for (const status of APPROVAL_STATUSES) {
      expect(APPROVAL_LABELS[status]).not.toBe(status);
    }
  });
});
