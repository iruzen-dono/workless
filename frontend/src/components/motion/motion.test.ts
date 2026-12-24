import { describe, expect, it } from "vitest";
import { formatCount } from "./motion";

const plain = (s: string) => s.replace(/\s/g, " ");

describe("formatCount", () => {
  it("groups the thousands the French way", () => {
    expect(plain(formatCount(1234567))).toBe("1 234 567");
  });

  it("rounds to the asked decimals with a comma", () => {
    expect(plain(formatCount(99.987, 2))).toBe("99,99");
    expect(plain(formatCount(12, 0))).toBe("12");
  });

  it("keeps the sign for a negative figure", () => {
    expect(plain(formatCount(-42))).toBe("-42");
  });
});
