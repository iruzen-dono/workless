import { describe, expect, it } from "vitest";
import { formatDuration } from "./format";

describe("formatDuration", () => {
  it("prints a dash for an unknown duration", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(undefined)).toBe("—");
    expect(formatDuration(0)).toBe("—");
  });

  it("keeps milliseconds and seconds under a minute", () => {
    expect(formatDuration(250)).toBe("250 ms");
    expect(formatDuration(1500)).toBe("1.5 s");
    expect(formatDuration(59_400)).toBe("59.4 s");
  });

  it("reads minutes and seconds under an hour", () => {
    expect(formatDuration(60_000)).toBe("1 min 0 s");
    expect(formatDuration(127_000)).toBe("2 min 7 s");
  });

  it("switches to hours, then days — a run paused 72 h is not 6787 min", () => {
    expect(formatDuration(3_661_000)).toBe("1 h 1 min");
    expect(formatDuration(407_233_092)).toBe("4 j 17 h");
  });
});
