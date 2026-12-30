import { beforeEach, describe, expect, it } from "vitest";
import type { Edge } from "@xyflow/react";
import { useWorkflowStore } from "./workflowStore";

function edge(id: string, edgeType: string): Edge {
  return {
    id,
    source: `${id}-source`,
    target: `${id}-target`,
    type: "dataflow",
    data: { edgeType },
  } as Edge;
}

describe("retypeEdge", () => {
  beforeEach(() => {
    useWorkflowStore.setState({ edges: [edge("e1", "success"), edge("e2", "success")] });
  });

  it("retypes one connection and leaves the others alone", () => {
    useWorkflowStore.getState().retypeEdge("e1", "error");

    const [first, second] = useWorkflowStore.getState().edges;

    expect(first.data?.edgeType).toBe("error");
    expect(second.data?.edgeType).toBe("success");
    expect(first.source).toBe("e1-source");
  });

  it("keeps the payload the connection already carried", () => {
    useWorkflowStore.setState({
      edges: [{ ...edge("e3", "success"), data: { edgeType: "success", sourceLabel: "Triage" } }],
    });

    useWorkflowStore.getState().retypeEdge("e3", "condition");

    expect(useWorkflowStore.getState().edges[0].data).toEqual({
      edgeType: "condition",
      sourceLabel: "Triage",
    });
  });

  it("does nothing when the id is unknown", () => {
    useWorkflowStore.getState().retypeEdge("missing", "error");

    expect(useWorkflowStore.getState().edges.map((e) => e.data?.edgeType)).toEqual([
      "success",
      "success",
    ]);
  });
});

describe("applyLastRun", () => {
  beforeEach(() => {
    useWorkflowStore.setState({
      nodes: [
        { id: "1", position: { x: 0, y: 0 }, data: { label: "Trigger" } },
        { id: "2", position: { x: 0, y: 100 }, data: { label: "HTTP" } },
      ],
      edges: [],
    });
  });

  it("peint le dernier run : statut et durée sur le bon nœud", () => {
    useWorkflowStore.getState().applyLastRun([{ stepId: 2, status: "failed", durationMs: 1250 }]);

    const [first, second] = useWorkflowStore.getState().nodes;
    expect(first.data.executionStatus).toBeUndefined();
    expect(second.data.executionStatus).toBe("failed");
    expect(second.data.runDurationMs).toBe(1250);
  });

  it("clearLastRun efface ce que applyLastRun a peint", () => {
    useWorkflowStore.getState().applyLastRun([{ stepId: 2, status: "completed", durationMs: 10 }]);
    useWorkflowStore.getState().clearLastRun();

    expect(useWorkflowStore.getState().nodes[1].data.executionStatus).toBeUndefined();
    expect(useWorkflowStore.getState().nodes[1].data.runDurationMs).toBeUndefined();
  });
});
