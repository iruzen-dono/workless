import { describe, expect, it } from "vitest";
import { EXECUTION_FILTERS, EXECUTION_STATUSES, STATUS_STYLES } from "./status-styles";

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
