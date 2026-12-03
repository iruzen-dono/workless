import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JsonBlock } from "./JsonBlock";

describe("JsonBlock", () => {
  it("pretty-prints an object instead of one long line", () => {
    render(<JsonBlock value={{ order: { id: 42, status: "paid" } }} />);

    const text = screen.getByTestId("json-block").textContent ?? "";

    expect(text).toContain("\n");
    expect(text).toContain('"id": 42');
    expect(text).toContain('"status": "paid"');
  });

  it("renders an empty object for null instead of crashing", () => {
    render(<JsonBlock value={null} />);

    expect(screen.getByTestId("json-block")).toHaveTextContent("{}");
  });

  it("renders an empty object for undefined", () => {
    render(<JsonBlock value={undefined} />);

    expect(screen.getByTestId("json-block")).toHaveTextContent("{}");
  });
});
