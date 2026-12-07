import { describe, expect, it } from "vitest";
import { KNOWN_STEP_TYPES, getFieldsForStepType } from "./StepConfigPanel";

/**
 * The panel is the only way to write a step's config in the canvas. A field
 * whose key no runner reads is worse than a missing field: the step saves, the
 * run succeeds, and the value never arrives (#89).
 *
 * Since #135 the contract has two halves:
 *
 * - the types this file draws itself (`KNOWN_STEP_TYPES`: triggers and the
 *   dataset picker) must only write keys the engine reads — that is what
 *   `KEYS_THE_ENGINE_READS` pins, taken from each runner's `$config[...]`;
 * - every other type is described by its **runner** (`DescribesConfig`, served
 *   by `GET /api/steps/types`), so the client must not invent a field for it.
 *   That half is checked in `StepConfigPanel.test.tsx`, where the endpoint is
 *   mocked with the schema the runner ships.
 */
const KEYS_THE_ENGINE_READS: Record<string, string[]> = {
  trigger: ["webhook_url"],
  webhook: ["webhook_url"],
  schedule: [],
  database_query: ["dataset", "limit"],
};

const DATASETS = ["executions", "workflows", "steps"];

describe("StepConfigPanel — the forms write the keys the runners read", () => {
  it("every hand-drawn type has a whitelist, so a new one cannot slip through", () => {
    const missing = Array.from(KNOWN_STEP_TYPES).filter(
      (type) => !(type in KEYS_THE_ENGINE_READS)
    );

    expect(missing).toEqual([]);
  });

  it("no key written by a hand-drawn form is ignored by the engine", () => {
    const violations: string[] = [];

    for (const type of KNOWN_STEP_TYPES) {
      const allowed = KEYS_THE_ENGINE_READS[type] ?? [];

      for (const field of getFieldsForStepType(type, DATASETS)) {
        // `label` is not config: it is saved on the step's own column.
        if (field.key === "label") continue;
        if (!allowed.includes(field.key)) {
          violations.push(`${type}.${field.key}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("database_query offers a dataset and no longer writes SQL", () => {
    const keys = getFieldsForStepType("database_query", DATASETS).map((field) => field.key);

    expect(keys).toContain("dataset");
    expect(keys).not.toContain("query");
    expect(keys).not.toContain("bindings");
    expect(keys).not.toContain("connection");
  });

  it("the dataset select comes from the API, not from a copy in the client", () => {
    const dataset = getFieldsForStepType("database_query", ["executions"]).find(
      (field) => field.key === "dataset"
    );

    expect(dataset?.options?.map((option) => option.value)).toEqual(["executions"]);
  });

  it("a type described by its runner has no client-side field list", () => {
    // `transform` used to have a hand-written form here; since #135 its fields
    // come from `TransformRunner::describe()`. The client may only add `label`.
    const keys = getFieldsForStepType("transform", DATASETS).map((field) => field.key);

    expect(keys).toEqual(["label"]);
  });
});
